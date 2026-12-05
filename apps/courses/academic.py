"""Curriculum assignment, verified academic records and the student's academic roadmap.

The roadmap is read-only presentation over existing authorities:
  curriculum  the published version assigned to the student (never a draft);
  enrollment  active student `course_access` rows on courses the curriculum links explicitly;
  completion  the newest verified academic record per course code (never inferred from mastery
              or from the academic year).
Knowledge Model access is not decided here: the roadmap only says which linked courses the
student is enrolled in; the course graph and learning endpoints keep their own checks.
"""

import re
from collections import defaultdict
from typing import Any

from apps.accounts.models import Account
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefCourseAccess, RefMembership
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

from .curriculum import published_release
from .curriculum_domain import placed_courses
from .models import ACADEMIC_STATUSES, AcademicRecord, CurriculumAssignment
from .services import CatalogError

CODE = re.compile(r"[A-Za-z]{2,6}[0-9][0-9A-Za-z]{0,4}")


def student_account(student_id: str) -> Account:
    """An active student by reference id, or the same 404 as any unknown id."""
    account = Account.objects.filter(ref_user_id=student_id, is_active=True).first()
    member = RefMembership.objects.filter(user_id=student_id, active=True).first()
    if account is None or member is None or member.role != "student":
        raise CatalogError(404, "not_found", "Student not found.")
    return account


def current_assignment(account) -> CurriculumAssignment | None:
    return CurriculumAssignment.objects.filter(account=account).order_by("-assigned_at", "-id").first()


def assign_curriculum(admin, student_id: str, major_id: str, version: int, *, audit) -> dict[str, Any]:
    account = student_account(student_id)
    if published_release(major_id, version) is None:
        raise CatalogError(404, "not_found", "Curriculum version not found.")
    row = CurriculumAssignment.objects.create(
        tenant_id=require_tenant_id(), account=account, major_id=major_id, version=version, assigned_by=admin
    )
    audit("curriculum.assigned", account)
    return assignment_view(row)


def assignment_view(row) -> dict[str, Any]:
    return {"major_id": row.major_id, "version": row.version, "assigned_at": row.assigned_at.isoformat()}


def record_status(admin, student_id: str, course_code: str, term: str, status: str, *, audit) -> dict[str, Any]:
    account = student_account(student_id)
    if not CODE.fullmatch(course_code or ""):
        raise CatalogError(400, "validation_error", "Invalid course code.", {"course_code": ["invalid"]})
    if status not in ACADEMIC_STATUSES:
        raise CatalogError(400, "validation_error", "Invalid academic status.", {"status": ["invalid_choice"]})
    row = AcademicRecord.objects.create(
        tenant_id=require_tenant_id(), account=account, course_code=course_code.upper(), term=term.strip(),
        status=status, recorded_by=admin,
    )
    audit("academic.recorded", account)
    return record_view(row)


def record_view(row) -> dict[str, Any]:
    return {"course_code": row.course_code, "term": row.term, "status": row.status, "recorded_at": row.recorded_at.isoformat()}


def student_history(student_id: str) -> dict[str, Any]:
    account = student_account(student_id)
    assignments = CurriculumAssignment.objects.filter(account=account).order_by("assigned_at", "id")
    records = AcademicRecord.objects.filter(account=account).order_by("recorded_at", "id")
    current = current_assignment(account)
    return {
        "current": assignment_view(current) if current else None,
        "assignments": [assignment_view(r) for r in assignments],
        "academic_records": [record_view(r) for r in records],
    }


def latest_records(account) -> dict[str, AcademicRecord]:
    latest: dict[str, AcademicRecord] = {}
    for row in AcademicRecord.objects.filter(account=account).order_by("recorded_at", "id"):
        latest[row.course_code.upper()] = row
    return latest


def roadmap(account) -> dict[str, Any]:
    """The student's own roadmap. Non-students get the generic 404 from the caller."""
    assignment = current_assignment(account)
    if assignment is None:
        return {"state": "no_curriculum"}
    release = published_release(assignment.major_id, assignment.version)
    if release is None:
        return {"state": "no_curriculum"}
    data = release.data
    enrolled = set(
        RefCourseAccess.objects.filter(user_id=account.ref_user_id, access_role="student", active=True)
        .values_list("course_id", flat=True)
    )
    records = latest_records(account)
    content = {"levels": [_plain(level) for level in data.levels]}
    dependents: dict[str, list[str]] = defaultdict(list)
    for _, _, course in placed_courses(content):
        for prereq in course.get("prerequisites", []):
            dependents[prereq.strip().upper()].append(course["code"])

    def node(entry: dict[str, Any]) -> dict[str, Any]:
        code = entry["code"].strip().upper()
        record = records.get(code)
        linked = entry.get("courseId")
        is_enrolled = bool(linked) and linked in enrolled
        if record is not None and record.status == "completed":
            status = "completed"
        elif is_enrolled:
            status = "enrolled"
        else:
            status = "not_enrolled"
        out = {
            "code": entry["code"],
            "title": entry["title"],
            "kind": entry.get("kind", "course"),
            "credit_hours": entry.get("creditHours"),
            "contact_hours": entry.get("contactHours"),
            "workload": entry.get("workload"),
            "lecture": entry.get("lecture"),
            "tutorial": entry.get("tutorial"),
            "lab": entry.get("lab"),
            "description": entry.get("description"),
            "prerequisites": list(entry.get("prerequisites", [])),
            "dependents": sorted(set(dependents.get(code, []))),
            "status": status,
            "academic_record": {"status": record.status, "term": record.term} if record else None,
            # Internal browsing only for an explicitly linked course the student is enrolled in.
            "course_id": linked if is_enrolled else None,
            "knowledge_map": is_enrolled,
        }
        return out

    levels = [
        {
            "level": level["level"],
            "label": level["label"],
            "terms": [{"label": t["label"], "courses": [node(c) for c in t.get("courses", [])]} for t in level.get("terms", [])],
            "courses": [node(c) for c in level.get("courses", [])],
        }
        for level in content["levels"]
    ]
    groups = []
    for group in data.electiveGroups:
        options = [node({**_plain(option), "kind": "elective_option"}) for option in group.options]
        groups.append({
            "code": group.code,
            "title": group.title,
            "select": group.select,
            "options": options,
            "chosen": [o["code"] for o in options if o["status"] in ("completed", "enrolled")],
        })
    major = RecordRepository().get_major(assignment.major_id)
    return {
        "state": "ready",
        "curriculum": {
            "major_id": assignment.major_id,
            "major_name": {"ar": major.data.name.ar, "en": major.data.name.en} if major else None,
            "program_title": data.programTitle,
            "version": data.version,
            "label": data.label,
        },
        "levels": levels,
        "elective_groups": groups,
    }


def _plain(value):
    return to_json(value)
