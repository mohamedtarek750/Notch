"""Official academic activities: assignments, quizzes, exams and practicals, with their policy history.

These are course records the instructor publishes, not consent-based learning data (D9 telemetry):
they exist without research consent and learner-data erasure never touches them. Rows carry
`tenant_id` with forced row-level security, like `nb_academic_record`.

`nb_activity` holds the current definition. Every publication or policy change appends one
`nb_activity_policy` row: a frozen snapshot that later attempts and submissions will reference,
so an attempt in progress keeps the rules it started under.
"""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

KINDS = ("assignment", "quiz", "exam", "practical")
EXAM_TYPES = ("midterm", "final", "other")
DELIVERIES = ("file_submission", "online_attempt", "offline")
STATUSES = ("draft", "published", "archived")
NAVIGATION = ("free", "sequential")
ASSISTANCE_MODES = ("standard", "guided", "strict")
ASSISTANCE_SCOPES = ("course", "all_courses")
ANSWER_RELEASE = ("never", "after_close")
# Which deliveries each kind allows. `offline` is in class or on paper: schedule only.
ALLOWED_DELIVERY = {
    "assignment": ("file_submission", "offline"),
    "quiz": ("online_attempt", "offline"),
    "exam": ("online_attempt", "offline"),
    "practical": DELIVERIES,
}
DEFAULT_ASSISTANCE = {"assignment": "guided", "quiz": "strict", "exam": "strict", "practical": "guided"}
# The fields one policy version freezes. Titles and instructions are content, not policy.
POLICY_FIELDS = (
    "assistance_mode", "assistance_scope", "time_limit_minutes", "attempt_limit", "navigation",
    "approved_resources", "answer_release", "opens_at", "due_at", "closes_at", "allow_resubmission",
)


def choices(values):
    return [(value, value) for value in values]


class Activity(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.TextField()
    course_id = models.CharField(max_length=160)
    kind = models.CharField(max_length=16, choices=choices(KINDS))
    exam_type = models.CharField(max_length=16, choices=choices(EXAM_TYPES), null=True)
    delivery = models.CharField(max_length=16, choices=choices(DELIVERIES))
    title_ar = models.CharField(max_length=200)
    title_en = models.CharField(max_length=200)
    instructions_ar = models.TextField(blank=True, default="")
    instructions_en = models.TextField(blank=True, default="")
    status = models.CharField(max_length=16, choices=choices(STATUSES), default="draft")
    published_at = models.DateTimeField(null=True)
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    opens_at = models.DateTimeField(null=True)
    due_at = models.DateTimeField(null=True)
    closes_at = models.DateTimeField(null=True)
    time_limit_minutes = models.PositiveSmallIntegerField(null=True)
    attempt_limit = models.PositiveSmallIntegerField(null=True)
    navigation = models.CharField(max_length=16, choices=choices(NAVIGATION), null=True)
    allow_resubmission = models.BooleanField(default=False)
    assistance_mode = models.CharField(max_length=16, choices=choices(ASSISTANCE_MODES))
    assistance_scope = models.CharField(max_length=16, choices=choices(ASSISTANCE_SCOPES), default="course")
    approved_resources = models.JSONField(default=list)
    answer_release = models.CharField(max_length=16, choices=choices(ANSWER_RELEASE), default="never")
    session_key = models.CharField(max_length=200, null=True)
    policy_version = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_activity"
        indexes = [
            models.Index(fields=["tenant_id", "course_id", "status", "due_at"], name="nb_activity_course"),
            models.Index(fields=["tenant_id", "status", "closes_at"], name="nb_activity_window"),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(kind__in=KINDS), name="nb_activity_kind"),
            models.CheckConstraint(condition=Q(status__in=STATUSES), name="nb_activity_status"),
            models.CheckConstraint(condition=Q(assistance_mode__in=ASSISTANCE_MODES), name="nb_activity_assistance_mode"),
            models.CheckConstraint(condition=Q(assistance_scope__in=ASSISTANCE_SCOPES), name="nb_activity_assistance_scope"),
            models.CheckConstraint(condition=Q(answer_release__in=ANSWER_RELEASE), name="nb_activity_answer_release"),
            models.CheckConstraint(
                condition=Q(kind="exam", exam_type__in=EXAM_TYPES) | (~Q(kind="exam") & Q(exam_type__isnull=True)),
                name="nb_activity_exam_type",
            ),
            models.CheckConstraint(
                condition=Q(kind="assignment", delivery__in=ALLOWED_DELIVERY["assignment"])
                | Q(kind__in=("quiz", "exam"), delivery__in=ALLOWED_DELIVERY["quiz"])
                | Q(kind="practical", delivery__in=DELIVERIES),
                name="nb_activity_delivery",
            ),
            models.CheckConstraint(
                condition=(Q(delivery="online_attempt", navigation__in=NAVIGATION,
                             attempt_limit__gte=1, attempt_limit__lte=20)
                           & (Q(time_limit_minutes__isnull=True)
                              | Q(time_limit_minutes__gte=1, time_limit_minutes__lte=600)))
                | (~Q(delivery="online_attempt") & Q(navigation__isnull=True, time_limit_minutes__isnull=True,
                                                     attempt_limit__isnull=True)),
                name="nb_activity_online_settings",
            ),
            models.CheckConstraint(
                condition=Q(assistance_scope="course") | Q(delivery="online_attempt"),
                name="nb_activity_all_courses_online_only",
            ),
            models.CheckConstraint(
                condition=Q(opens_at__isnull=True) | Q(due_at__isnull=True) | Q(opens_at__lte=F("due_at")),
                name="nb_activity_opens_before_due",
            ),
            models.CheckConstraint(
                condition=Q(due_at__isnull=True) | Q(closes_at__isnull=True) | Q(due_at__lte=F("closes_at")),
                name="nb_activity_due_before_close",
            ),
            models.CheckConstraint(
                condition=~Q(status="published") | Q(published_at__isnull=False, published_by__isnull=False,
                                                due_at__isnull=False, policy_version__gte=1),
                name="nb_activity_published_fields",
            ),
        ]


class AppendOnlyPolicies(models.QuerySet):
    def update(self, **kwargs):
        raise TypeError("Activity policy versions are append-only.")

    def delete(self):
        raise TypeError("Activity policy versions are append-only.")

    def bulk_update(self, *args, **kwargs):
        raise TypeError("Activity policy versions are append-only.")


class ActivityPolicy(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.TextField()
    activity = models.ForeignKey(Activity, on_delete=models.PROTECT, related_name="policies")
    version = models.PositiveIntegerField()
    snapshot = models.JSONField()
    changed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    changed_at = models.DateTimeField(default=timezone.now)

    objects = AppendOnlyPolicies.as_manager()

    class Meta:
        db_table = "nb_activity_policy"
        constraints = [models.UniqueConstraint(fields=["activity", "version"], name="nb_activity_policy_version")]
