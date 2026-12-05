"""Instructor writes on activities: scope first, then validation, then one atomic write with audit.

Publishing, and any later policy change on a published activity, appends a policy version.
In increment 1 no attempts or submissions exist, so a published activity may still be edited or
unpublished; a policy change must be confirmed explicitly (Strict spec §4).
"""

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import APIException, ErrorDetail, ValidationError

from apps.accounts.services import audit
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefMaterialVersion
from apps.staff.services import require_course

from .domain import iso
from .models import (
    ALLOWED_DELIVERY,
    DEFAULT_ASSISTANCE,
    POLICY_FIELDS,
    Activity,
    ActivityPolicy,
)

CONTENT_FIELDS = ("title", "instructions")
SCALAR_FIELDS = (
    "kind", "exam_type", "delivery", "opens_at", "due_at", "closes_at", "time_limit_minutes", "attempt_limit",
    "navigation", "allow_resubmission", "assistance_mode", "assistance_scope", "approved_resources",
    "answer_release", "session_key",
)
ONLINE_ONLY = ("time_limit_minutes", "attempt_limit", "navigation")


class ActivityConflict(APIException):
    status_code = 409
    default_code = "activity_conflict"
    default_detail = "The activity cannot change this way in its current state."

    def __init__(self, code, detail):
        super().__init__(detail, code)


def invalid(field, code, message):
    return ValidationError({field: [ErrorDetail(message, code=code)]})


def activity_for(course_id, activity_id, **filters):
    row = Activity.objects.filter(course_id=course_id, pk=activity_id, **filters).first()
    if row is None:
        raise Http404
    return row


def apply(row, data):
    for field in SCALAR_FIELDS:
        if field in data:
            setattr(row, field, data[field])
    for field in CONTENT_FIELDS:
        if field in data:
            setattr(row, f"{field}_ar", data[field]["ar"])
            setattr(row, f"{field}_en", data[field]["en"])


def normalize(row, data, *, creating):
    """Fill defaults the instructor did not choose, then refuse any combination the rules forbid."""
    if row.delivery not in ALLOWED_DELIVERY[row.kind]:
        raise invalid("delivery", "invalid_for_kind", f"A {row.kind} cannot use {row.delivery} delivery.")
    if row.kind == "exam":
        row.exam_type = row.exam_type or "other"
    elif row.exam_type is not None:
        raise invalid("exam_type", "exam_only", "Only exams have an exam type.")
    online = row.delivery == "online_attempt"
    if online:
        row.attempt_limit = row.attempt_limit or 1
        row.navigation = row.navigation or "free"
    else:
        for field in ONLINE_ONLY:
            if data.get(field) is not None:
                raise invalid(field, "online_only", "Only online attempts take this setting.")
            setattr(row, field, None)
    if creating or "kind" in data:
        row.assistance_mode = data.get("assistance_mode") or DEFAULT_ASSISTANCE[row.kind]
    if "assistance_scope" not in data and (creating or {"assistance_mode", "delivery", "kind"} & data.keys()):
        row.assistance_scope = "all_courses" if online and row.assistance_mode == "strict" else "course"
    if row.assistance_scope == "all_courses" and not online:
        raise invalid("assistance_scope", "online_only", "Only a timed online attempt can restrict other courses.")
    if row.opens_at and row.due_at and row.opens_at > row.due_at:
        raise invalid("opens_at", "after_due", "The activity must open before it is due.")
    if row.due_at and row.closes_at and row.due_at > row.closes_at:
        raise invalid("closes_at", "before_due", "The activity cannot close before it is due.")
    if row.closes_at and not row.due_at:
        raise invalid("due_at", "required", "A closing time needs a due time.")
    keys = {r["source_key"] for r in row.approved_resources if r["type"] == "material"}
    if row.session_key:
        keys.add(row.session_key)
    if keys:
        known = set(RefMaterialVersion.objects.filter(course_id=row.course_id, source_key__in=keys)
                    .values_list("source_key", flat=True))
        if row.session_key and row.session_key not in known:
            raise invalid("session_key", "unknown_material", "No material of this course has this key.")
        if keys - known:
            raise invalid("approved_resources", "unknown_material", "No material of this course has this key.")


def snapshot(row):
    return {field: iso(value) if field.endswith("_at") else value
            for field in POLICY_FIELDS for value in [getattr(row, field)]}


def append_policy(account, row):
    row.policy_version += 1
    ActivityPolicy.objects.create(
        tenant_id=require_tenant_id(), activity=row, version=row.policy_version,
        snapshot=snapshot(row), changed_by=account,
    )


@transaction.atomic
def create_activity(account, course_id, data):
    require_course(account, course_id)
    row = Activity(tenant_id=require_tenant_id(), course_id=course_id, created_by=account, approved_resources=[])
    apply(row, data)
    normalize(row, data, creating=True)
    row.save(force_insert=True)
    audit(account, "academics.activity_created", "activity", row.pk)
    return row


@transaction.atomic
def update_activity(account, course_id, activity_id, data):
    require_course(account, course_id)
    row = Activity.objects.select_for_update().filter(course_id=course_id, pk=activity_id).first()
    if row is None:
        raise Http404
    if row.status == "archived":
        raise ActivityConflict("activity_archived", "An archived activity cannot be edited.")
    data = dict(data)
    confirmed = data.pop("policy_confirmed", False)
    if row.status == "published" and {"kind", "delivery"} & data.keys() and (
        data.get("kind", row.kind) != row.kind or data.get("delivery", row.delivery) != row.delivery
    ):
        raise ActivityConflict("published_locked", "Unpublish the activity to change its kind or delivery.")
    before = snapshot(row)
    apply(row, data)
    normalize(row, data, creating=False)
    policy_changed = row.status == "published" and snapshot(row) != before
    if policy_changed:
        if not confirmed:
            raise ActivityConflict("policy_confirmation_required",
                                   "Changing the policy of a published activity must be confirmed.")
        append_policy(account, row)
    row.updated_at = timezone.now()
    row.save()
    audit(account, "academics.policy_changed" if policy_changed else "academics.activity_updated", "activity", row.pk)
    return row


@transaction.atomic
def publish_activity(account, course_id, activity_id, confirmed):
    require_course(account, course_id, publish=True)
    row = Activity.objects.select_for_update().filter(course_id=course_id, pk=activity_id).first()
    if row is None:
        raise Http404
    if row.status != "draft":
        raise ActivityConflict("not_a_draft", "Only a draft can be published.")
    if not confirmed:
        raise invalid("policy_confirmed", "required", "Publishing must confirm the activity's policy.")
    if row.due_at is None:
        raise invalid("due_at", "required", "A published activity needs a due time.")
    now = timezone.now()
    row.status, row.published_at, row.published_by, row.updated_at = "published", now, account, now
    append_policy(account, row)
    row.save()
    audit(account, "academics.policy_published", "activity", row.pk)
    return row


@transaction.atomic
def set_status(account, course_id, activity_id, target):
    """unpublish: published -> draft. archive: draft or published -> archived (final)."""
    require_course(account, course_id, publish=True)
    row = Activity.objects.select_for_update().filter(course_id=course_id, pk=activity_id).first()
    if row is None:
        raise Http404
    allowed = {"draft": ("published",), "archived": ("draft", "published")}[target]
    if row.status not in allowed:
        raise ActivityConflict("invalid_transition", f"A {row.status} activity cannot become {target}.")
    row.status, row.updated_at = target, timezone.now()
    row.save()
    audit(account, "academics.activity_unpublished" if target == "draft" else "academics.activity_archived",
          "activity", row.pk)
    return row
