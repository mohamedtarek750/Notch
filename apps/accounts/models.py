import uuid

from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.contrib.auth.password_validation import validate_password
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone

from .privacy import CONSENT_AUDIT_ACTIONS, WITHDRAWAL_POLICIES, utc_day


def utc_day_expression(field):
    return models.Func(models.Value("day"), models.F(field), models.Value("UTC"),
                       function="DATE_TRUNC", output_field=models.DateTimeField())


class AccountManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, university_email, password=None, **extra_fields):
        account = self.model(university_email=university_email, **extra_fields)
        account.clean()
        if password is None:
            account.set_unusable_password()
        else:
            validate_password(password, account)
            account.set_password(password)
        account.full_clean()
        account.save(using=self._db)
        return account

    def create_superuser(self, university_email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if not extra_fields["is_staff"] or not extra_fields["is_superuser"]:
            raise ValueError("Superusers must have staff and superuser permissions.")
        return self.create_user(university_email, password, **extra_fields)


class Account(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    university_email = models.EmailField(unique=True)
    ref_user_id = models.CharField(max_length=160, unique=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    display_name_ar = models.CharField(max_length=5000, blank=True)
    display_name_en = models.CharField(max_length=5000, blank=True)

    objects = AccountManager()
    USERNAME_FIELD = "university_email"
    EMAIL_FIELD = "university_email"
    REQUIRED_FIELDS = ["ref_user_id"]

    class Meta:
        db_table = "nb_account"
        constraints = [models.UniqueConstraint(Lower("university_email"), name="nb_account_email_ci")]

    def clean(self):
        super().clean()
        self.university_email = self.university_email.strip().casefold()

    def __str__(self):
        return str(self.pk)


class Learner(models.Model):
    learner_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(Account, null=True, on_delete=models.SET_NULL, related_name="learners")
    course_id = models.CharField(max_length=160)
    status = models.CharField(max_length=16, default="active", choices=[
        ("active", "active"), ("withdrawn", "withdrawn"), ("erased", "erased"),
    ])

    class Meta:
        db_table = "nb_learner"
        constraints = [models.UniqueConstraint(fields=["account", "course_id"], name="nb_learner_account_course")]


class ConsentRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey(Learner, on_delete=models.PROTECT, related_name="consents")
    course_id = models.CharField(max_length=160)
    form_version = models.CharField(max_length=160)
    status = models.CharField(max_length=16, choices=[("active", "active"), ("withdrawn", "withdrawn")])
    consented_at = models.DateTimeField(default=utc_day)
    withdrawn_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "nb_consent_record"
        constraints = [
            models.UniqueConstraint(fields=["learner", "course_id"], condition=models.Q(status="active"),
                                    name="nb_consent_one_active"),
            models.CheckConstraint(condition=models.Q(status__in=["active", "withdrawn"]), name="nb_consent_status"),
            models.CheckConstraint(condition=(models.Q(status="active", withdrawn_at__isnull=True)
                                              | models.Q(status="withdrawn", withdrawn_at__isnull=False)),
                                   name="nb_consent_withdrawn_timestamp"),
            models.CheckConstraint(condition=models.Q(consented_at=utc_day_expression("consented_at")),
                                   name="nb_consent_consented_day"),
            models.CheckConstraint(condition=(models.Q(withdrawn_at__isnull=True)
                                              | models.Q(withdrawn_at=utc_day_expression("withdrawn_at"))),
                                   name="nb_consent_withdrawn_day"),
        ]

    def save(self, *args, **kwargs):
        self.consented_at = utc_day(self.consented_at)
        if self.withdrawn_at is not None:
            self.withdrawn_at = utc_day(self.withdrawn_at)
        return super().save(*args, **kwargs)


class Preference(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.OneToOneField(Account, on_delete=models.CASCADE, related_name="preference")
    lesson_language = models.CharField(max_length=8, null=True, blank=True,
                                       choices=[("ar", "ar"), ("en", "en"), ("mixed", "mixed")])
    presentation = models.CharField(max_length=8, null=True, blank=True,
                                     choices=[(value, value) for value in ("short", "detailed", "steps", "example")])
    ui_language = models.CharField(max_length=2, null=True, blank=True, choices=[("ar", "ar"), ("en", "en")])
    onboarding_draft = models.JSONField(default=dict, blank=True)
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)
    # Phase 7 (D-LS1): learned defaults from counted explicit choices. Off stops recording and using them;
    # a locked key always uses the learner's own answer.
    auto_personalization = models.BooleanField(default=True)
    personalization_locks = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = "nb_preference"


class PreferenceSignal(models.Model):
    """D-LS1: how often the learner explicitly chose one value. Only a count and the UTC day of the last
    choice are kept: no durations, no answers, no finer timestamps, no inferred learning style."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="preference_signals")
    signal = models.CharField(max_length=16)
    value = models.CharField(max_length=24)
    count = models.PositiveIntegerField(default=0)
    last_day = models.DateField()

    class Meta:
        db_table = "nb_preference_signal"
        constraints = [models.UniqueConstraint(fields=["account", "signal", "value"], name="nb_preference_signal_one")]


class LoginThrottle(models.Model):
    """One durable pair-key state row; only this user's attempts take its lock."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=64, unique=True)
    failures = models.PositiveIntegerField(default=0)
    window_started_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "nb_login_throttle"


class LoginReservation(models.Model):
    """A failed attempt, published only after unsuccessful verification."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ip_key = models.CharField(max_length=64)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "nb_login_reservation"
        indexes = [models.Index(fields=["ip_key", "created_at"], name="nb_login_ip_window")]


class LoginFailureGuard(models.Model):
    """Serialize failure publication only, after password verification has finished."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=64, unique=True)
    updated_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "nb_login_failure_guard"


class AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise TypeError("Audit events are append-only.")

    def delete(self):
        raise TypeError("Audit events are append-only.")

    def bulk_update(self, *args, **kwargs):
        raise TypeError("Audit events are append-only.")


class AuditEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(Account, null=True, blank=True, on_delete=models.PROTECT, related_name="audit_events")
    action = models.CharField(max_length=80)
    entity = models.CharField(max_length=80)
    entity_id = models.CharField(max_length=160)
    occurred_at = models.DateTimeField(default=timezone.now, editable=False)
    policy = models.CharField(max_length=6, null=True, blank=True, choices=[(value, value) for value in WITHDRAWAL_POLICIES])

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        db_table = "nb_audit_event"
        constraints = [models.CheckConstraint(
            condition=(~models.Q(action__in=CONSENT_AUDIT_ACTIONS) | (
                models.Q(actor__isnull=True, entity="course", policy__isnull=False, policy__in=WITHDRAWAL_POLICIES)
                & models.Q(occurred_at=utc_day_expression("occurred_at"))
            )), name="nb_consent_audit_private",
        )]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise TypeError("Audit events are append-only.")
        if self.action in CONSENT_AUDIT_ACTIONS:
            self.actor = None
            self.occurred_at = utc_day(self.occurred_at)
            self.policy = self.policy or settings.WITHDRAWAL_POLICY
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise TypeError("Audit events are append-only.")
