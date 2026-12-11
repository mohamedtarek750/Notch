"""Account services own identity writes; reference access always uses tenant_context."""

import re

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.db import transaction
from django.http import Http404
from django.utils import timezone

from apps.core.middleware import tenant_context
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

from .hooks import get_erase_learner_hook
from .models import Account, AuditEvent, ConsentRecord, Learner, PreferenceSignal
from .privacy import CONSENT_AUDIT_ACTIONS, utc_day

ROLES = {"student", "instructor", "advisor"}
AUDIT_ENTITIES = {
    "account", "course", "faculty", "major", "material", "material_version", "evidence_chunk",
    "graph_release", "question", "item", "bank", "engine_job", "advisor_note", "intervention",
    "override", "announcement", "course_setting", "consent", "activity", "term", "settings",
}


def audit(actor, action, entity, entity_id):
    """No arbitrary payload or human text: identifiers and machine action codes only."""
    if not re.fullmatch(r"[a-z][a-z0-9_.]{0,79}", action):
        raise ValueError("Audit action must be a machine code.")
    if entity not in AUDIT_ENTITIES:
        raise ValueError("Unrecognized audit entity.")
    # Reference IDs are opaque strings; L2 IDs are UUIDs. Callers supply IDs only.
    entity_id = str(entity_id)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9:._-]{0,159}", entity_id):
        raise ValueError("Audit entity identifier must be an opaque identifier without personal data.")
    values = {"actor": actor, "action": action, "entity": entity, "entity_id": entity_id}
    if action in CONSENT_AUDIT_ACTIONS:
        if entity != "course":
            raise ValueError("Consent audit records identify the course only.")
        values.update(actor=None, occurred_at=utc_day(timezone.now()), policy=settings.WITHDRAWAL_POLICY)
    elif action == "data.erase":
        if entity != "consent" or entity_id != "all":
            raise ValueError("Erase audits must not identify an account or learner.")
        values.update(actor=None, occurred_at=utc_day(timezone.now()), policy=settings.WITHDRAWAL_POLICY)
    return AuditEvent.objects.create(**values)


def course_access(account, course_id, role=None):
    with tenant_context():
        membership = RefMembership.objects.filter(user_id=account.ref_user_id, active=True).first()
        if membership is None:
            raise Http404
        query = RefCourseAccess.objects.filter(user_id=account.ref_user_id, course_id=course_id, active=True)
        if role:
            query = query.filter(access_role=role)
        access = query.first()
        if access is None:
            raise Http404
        return access


def create_reference_user(ref_user_id, name, external_id=None):
    """The account service is the only writer of `users`: one new reference identity, never an update."""
    if RefUser.objects.filter(id=ref_user_id).exists():
        raise ValidationError({"ref_user_id": ["duplicate"]})
    RefUser(tenant_id=require_tenant_id(), id=ref_user_id, name={"ar": name["ar"], "en": name["en"]},
            external_id=external_id or None).save(force_insert=True)


def _reference_identity(ref_user_id, courses):
    reference = RefUser.objects.select_for_update().filter(id=ref_user_id).first()
    if reference is None:
        raise ValidationError({"ref_user_id": ["Unknown reference user."]})
    for course in courses:
        if RecordRepository().get_course(course) is None:
            raise ValidationError({"course": ["Unknown reference course."]})
    return reference


def validate_reference_roles(ref_user_id, role, courses):
    """Validate only reference rows this provision would write, inside tenant_context."""
    member = RefMembership.objects.select_for_update().filter(user_id=ref_user_id).first()
    if member is not None and member.role != role:
        raise ValidationError({"role": ["Existing reference membership role conflicts with the requested role."]})
    for access in RefCourseAccess.objects.select_for_update().filter(user_id=ref_user_id, course_id__in=courses):
        if access.access_role != role:
            raise ValidationError({"courses": ["Existing course access role conflicts with the requested role."]})


@transaction.atomic
def provision_account(*, email, role, ref_user_id, password, courses=(), actor=None):
    if role not in ROLES:
        raise ValidationError({"role": ["Invalid role."]})
    with tenant_context():
        reference = _reference_identity(ref_user_id, courses)
        validate_reference_roles(ref_user_id, role, courses)
        account = Account.objects.create_user(
            university_email=email, password=password, ref_user_id=ref_user_id,
            display_name_ar=reference.name.get("ar", ""), display_name_en=reference.name.get("en", ""),
        )
        tenant_id = require_tenant_id()
        RefMembership.objects.update_or_create(
            tenant_id=tenant_id, user_id=ref_user_id, defaults={"role": role, "active": True},
        )
        for course in courses:
            RefCourseAccess.objects.update_or_create(
                tenant_id=tenant_id, user_id=ref_user_id, course_id=course,
                defaults={"access_role": role, "active": True},
                create_defaults={"access_role": role, "active": True, "can_review": False, "can_publish": False},
            )
            if role == "student":
                get_or_create_learner(account, course)
        audit(actor or account, "account.create", "account", account.pk)
        return account


@transaction.atomic
def get_or_create_learner(account, course):
    course_id = course if isinstance(course, str) else course.id
    course_access(account, course_id, "student")
    # Lock only learning-side tuples. Account locks leave an xmax that can be
    # joined to learner/consent xmin even after the account link is destroyed.
    # The unique account/course constraint handles concurrent first creation;
    # get_or_create's lookup/retry also takes this learner lock.
    learner, _ = Learner.objects.select_for_update().get_or_create(account=account, course_id=course_id)
    return learner


def _validate_version(form_version):
    if form_version != settings.CONSENT_VERSION:
        raise ValidationError({"form_version": ["Must equal CONSENT_VERSION."]})


@transaction.atomic
def accept_consent(account, course_id, form_version):
    _validate_version(form_version)
    learner = get_or_create_learner(account, course_id)
    # The learner lock serializes accept, withdraw, erase and event admission.
    record, created = ConsentRecord.objects.get_or_create(
        learner=learner, course_id=course_id, status="active", defaults={"form_version": form_version},
    )
    if not created and record.form_version != form_version:
        record.form_version = form_version
        record.consented_at = utc_day(timezone.now())
        record.save(update_fields=["form_version", "consented_at"])
    if created:
        # Audit must not recreate the account-to-learner mapping after delinking.
        audit(account, "consent.accept", "course", course_id)
    return record


def _delink(learner):
    learner.account_id = None
    learner.save(update_fields=["account"])


def _retain(learner):
    # D14a: withdrawal changes the consent proof only, not the learner or its link.
    return None


def withdrawal_policy():
    """D14a dispatch; deletion requires the registered T-06 privileged erase hook."""
    policy = settings.WITHDRAWAL_POLICY
    if policy == "delink":
        return _delink
    if policy == "retain":
        return _retain
    if policy == "delete":
        get_erase_learner_hook()
        return erase_learner
    raise ImproperlyConfigured(f"Unknown WITHDRAWAL_POLICY {policy!r}; expected delink, retain or delete.")


@transaction.atomic
def withdraw_consent(account, course_id, form_version):
    _validate_version(form_version)
    learner = Learner.objects.select_for_update().filter(account=account, course_id=course_id).first()
    if learner is None:
        raise Http404
    if not ConsentRecord.objects.filter(learner=learner, course_id=course_id).exists():
        from rest_framework.exceptions import APIException
        error = APIException("There is no consent to withdraw.", code="conflict")
        error.status_code = 409
        raise error
    apply_policy = withdrawal_policy()
    ConsentRecord.objects.filter(learner=learner, course_id=course_id, status="active").update(
        status="withdrawn", withdrawn_at=utc_day(timezone.now()),
    )
    apply_policy(learner)
    audit(account, "consent.withdraw", "course", course_id)


@transaction.atomic
def erase_learner(learner):
    """Keep consent proof, invoke the privileged hook, then retain an erased tombstone."""
    hook = get_erase_learner_hook()
    learner = Learner.objects.select_for_update().get(pk=learner.pk)
    ConsentRecord.objects.filter(learner=learner, status="active").update(
        status="withdrawn", withdrawn_at=utc_day(timezone.now()),
    )
    hook(learner.pk)
    learner.account_id = None
    learner.status = "erased"
    learner.save(update_fields=["account", "status"])


@transaction.atomic
def erase_my_data(account):
    # Explicit erase always deletes through the hook, independent of withdrawal policy.
    get_erase_learner_hook()
    for learner in Learner.objects.select_for_update().filter(account=account).order_by("pk"):
        erase_learner(learner)
    # Phase 7: counts of explicit choices are account-level learning data and go with the erasure.
    PreferenceSignal.objects.filter(account=account).delete()
    # An actor/account-keyed audit in this transaction would expose exactly the
    # same xmin as the erased learner. Keep only an anonymous operation receipt.
    audit(None, "data.erase", "consent", "all")
