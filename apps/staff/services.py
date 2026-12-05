"""Staff mutations: scope before validation, atomic writes and payload-free audit."""

import hashlib
import re

from django.db import transaction
from django.http import Http404
from django.utils import timezone

from apps.accounts.services import audit, course_access
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefMembership,
    RefUser,
)
from apps.reference.records import RecordRepository

from .models import AdvisorNote, Announcement, CourseSetting, Intervention, Override


def require_course(account, course_id, *, publish=False, review=False):
    access = course_access(account, course_id, "instructor")
    if publish and not access.can_publish:
        raise Http404
    if review and not access.can_review:
        raise Http404
    if RecordRepository().get_course(course_id) is None:
        raise Http404
    return access


@transaction.atomic
def review_evidence_page(account, course_id, material_id, page_id, data):
    require_course(account, course_id, review=True)
    updated = RecordRepository().review_evidence_page(
        course_id, material_id, page_id, data["status"], data["note"]
    )
    if not updated:
        raise Http404
    identity = audit_id(f"course:{course_id}:material:{material_id}:page:{page_id}")
    audit(
        account, f"staff.evidence_review.{data['status']}", "evidence_chunk", identity
    )


def require_objective(course_id, objective_id):
    if not any(
        row.data.objectiveId == objective_id
        for row in RecordRepository().list_objectives(course_id)
    ):
        raise Http404


def active_students():
    return RefMembership.objects.filter(active=True, role="student").values("user_id")


def require_student_course(student_id, course_id):
    if not RefCourseAccess.objects.filter(
        user_id=student_id,
        user_id__in=active_students(),
        course_id=course_id,
        active=True,
        access_role="student",
    ).exists():
        raise Http404


def assigned_students(account):
    if not RefMembership.objects.filter(
        user_id=account.ref_user_id, role="advisor", active=True
    ).exists():
        raise Http404
    assigned = RefAdvisorAssignment.objects.filter(
        advisor_id=account.ref_user_id, active=True
    ).values("student_id")
    return (
        RefUser.objects.filter(id__in=assigned)
        .filter(id__in=active_students())
        .order_by("id")
    )


def require_assigned(account, student_id):
    student = assigned_students(account).filter(id=student_id).first()
    if student is None:
        raise Http404
    return student


def audit_id(value):
    if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9:._-]{0,159}", str(value)):
        return str(value)
    return "opaque:" + hashlib.sha256(str(value).encode()).hexdigest()[:32]


@transaction.atomic
def save_settings(account, course_id, data):
    require_course(account, course_id, publish=True)
    row, _ = CourseSetting.objects.update_or_create(course_id=course_id, defaults=data)
    audit(account, "staff.settings_updated", "course_setting", audit_id(course_id))
    return {"tutor_strictness": row.tutor_strictness}


@transaction.atomic
def create_content(account, course_id, data, *, intervention=False):
    require_course(account, course_id, publish=True)
    if intervention:
        require_objective(course_id, data["objective_id"])
    fields = {
        f"{key}_{locale}": data[key][locale]
        for key in ("title", "body")
        for locale in ("ar", "en")
    }
    model = Intervention if intervention else Announcement
    if intervention:
        fields["objective_id"] = data["objective_id"]
    row = model.objects.create(course_id=course_id, author=account, **fields)
    entity = "intervention" if intervention else "announcement"
    audit(account, f"staff.{entity}_created", entity, row.pk)


@transaction.atomic
def create_override(account, course_id, data):
    require_course(account, course_id, publish=True)
    require_student_course(data["student_id"], course_id)
    require_objective(course_id, data["objective_id"])
    row = Override.objects.create(course_id=course_id, author=account, **data)
    audit(account, "staff.override_created", "override", row.pk)
    return {"override_id": str(row.pk)}


@transaction.atomic
def undo_override(account, course_id, override_id):
    require_course(account, course_id, publish=True)
    row = (
        Override.objects.select_for_update()
        .filter(pk=override_id, course_id=course_id, deleted_at__isnull=True)
        .first()
    )
    if row is None:
        raise Http404
    row.deleted_at = timezone.now()
    row.save(update_fields=["deleted_at"])
    audit(account, "staff.override_undone", "override", row.pk)


@transaction.atomic
def create_note(account, student_id, data):
    require_assigned(account, student_id)
    require_student_course(student_id, data["course_id"])
    row = AdvisorNote.objects.create(author=account, student_id=student_id, **data)
    audit(account, "staff.advisor_note_created", "advisor_note", row.pk)
