"""Admin Portal writes. Call inside tenant_context() (TenantMiddleware does this for every request).

Every write goes to the table the other portals already read, so a change here is what the
Student, Instructor and Advisor portals see on their next request:
  identity        users (create only, through accounts.services) + nb_account + memberships
  enrollment      course_access rows with access_role="student" (+ the learner row, as provisioning does)
  teaching        course_access rows with access_role="instructor" and the can_review/can_publish flags
  advising        advisor_assignments
  catalog         faculty / major / course rows in `records`, through RecordRepository
Nothing is deleted: removal sets `active` to false, so learning history and exam sessions keep
their foreign keys. Every mutation writes a payload-free audit event in the same transaction.
"""

import re
import secrets
from datetime import date
from typing import Any

from django.contrib.auth.models import Group
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import Q

from apps.accounts.models import Account
from apps.accounts.services import audit, create_reference_user, get_or_create_learner, provision_account
from apps.courses import academic
from apps.courses.domain import has_loop
from apps.courses.services import CatalogError
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership
from apps.reference.records import RecordRepository, RecordValidationError
from apps.reference.schemas import to_json

from . import terms as term_links
from .models import (
    CAPABILITIES, GROUPS, MAX_ACADEMIC_YEAR, SEMESTERS, TERM_YEAR_MAX, TERM_YEAR_MIN, AcademicProfile, AcademicTerm,
    CourseTerm, InstitutionSettings,
)
from .permissions import APP, capabilities_of

ROLE_PREFIX = {"student": "s", "instructor": "i", "advisor": "a"}
INSTITUTION_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,39}")
COURSE_CODE = re.compile(r"[A-Za-z]{2,6}[0-9][0-9A-Za-z]{0,6}")
SUPER_GROUP = "Super Admin"


class AdminError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.details = status, code, message, details or {}


def invalid(field: str, code: str, message: str = "Invalid request.") -> AdminError:
    return AdminError(400, "validation_error", message, {field: [code]})


def not_found(message: str = "Resource not found.") -> AdminError:
    return AdminError(404, "not_found", message)


def conflict(field: str, code: str, message: str) -> AdminError:
    return AdminError(409, "conflict", message, {field: [code]})


# ---------------------------------------------------------------- shared lookups


def audit_id(value: str) -> str:
    from apps.courses.views import _audit_reference

    return _audit_reference(value)


def membership(ref_user_id: str) -> RefMembership | None:
    return RefMembership.objects.filter(user_id=ref_user_id).first()


def person_account(ref_user_id: str, role: str) -> tuple[Account, RefMembership]:
    member = membership(ref_user_id)
    account = Account.objects.filter(ref_user_id=ref_user_id).first()
    if member is None or member.role != role or account is None:
        raise not_found()
    return account, member


def require_course(course_id: str):
    course = RecordRepository().get_course(course_id)
    if course is None:
        raise not_found("Course not found.")
    return course


def _clean_text(value: Any, field: str, *, maximum: int = 160, required: bool = True) -> str:
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise invalid(field, "invalid_type")
    value = value.strip()
    if required and not value:
        raise invalid(field, "required")
    if len(value) > maximum:
        raise invalid(field, "too_long")
    return value


def _clean_name(data: dict, *, required: bool = True) -> dict[str, str]:
    en = _clean_text(data.get("name_en"), "name_en", maximum=160, required=required)
    ar = _clean_text(data.get("name_ar"), "name_ar", maximum=160, required=False)
    return {"en": en, "ar": ar or en}


def _clean_email(value: Any) -> str:
    email = _clean_text(value, "email", maximum=254).casefold()
    try:
        validate_email(email)
    except ValidationError:
        raise invalid("email", "invalid") from None
    return email


def _clean_institution_id(value: Any) -> str:
    text = _clean_text(value, "institution_id", maximum=40, required=False)
    if text and not INSTITUTION_ID.fullmatch(text):
        raise invalid("institution_id", "invalid")
    return text


def _check_unique_identity(email: str | None, institution_id: str, *, except_account: Account | None = None):
    if email is not None:
        taken = Account.objects.filter(university_email__iexact=email)
        if except_account is not None:
            taken = taken.exclude(pk=except_account.pk)
        if taken.exists():
            raise conflict("email", "duplicate", "An account with this university email already exists.")
    if institution_id:
        taken = AcademicProfile.objects.filter(tenant_id=require_tenant_id(), institution_id__iexact=institution_id)
        if except_account is not None:
            taken = taken.exclude(account=except_account)
        if taken.exists():
            raise conflict("institution_id", "duplicate", "This institutional ID is already in use.")


def _clean_structure(faculty_id: Any, major_id: Any) -> tuple[str, str]:
    repo = RecordRepository()
    faculty_id = _clean_text(faculty_id, "faculty_id", required=False)
    major_id = _clean_text(major_id, "major_id", required=False)
    if faculty_id and repo.get_faculty(faculty_id) is None:
        raise invalid("faculty_id", "unknown")
    if major_id:
        major = repo.get_major(major_id)
        if major is None:
            raise invalid("major_id", "unknown")
        if faculty_id and major.data.facultyId != faculty_id:
            raise invalid("major_id", "not_in_faculty")
        faculty_id = faculty_id or major.data.facultyId
    return faculty_id, major_id


def _clean_year(value: Any) -> int | None:
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_ACADEMIC_YEAR:
        raise invalid("academic_year", "invalid")
    return value


def _id_list(value: Any, field: str, *, maximum: int = 500) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > maximum:
        raise invalid(field, "invalid")
    out = []
    for item in value:
        if not isinstance(item, str) or not item or len(item) > 160:
            raise invalid(field, "invalid")
        out.append(item)
    return list(dict.fromkeys(out))


def _password(value: Any, account: Account | None = None) -> tuple[str, bool]:
    """(password, generated). A generated one is returned once to the administrator and never stored in clear."""
    if value in (None, ""):
        return secrets.token_urlsafe(12) + "-" + secrets.token_hex(2), True
    if not isinstance(value, str) or len(value) > 128:
        raise invalid("password", "invalid")
    try:
        validate_password(value, account)
    except ValidationError:
        raise invalid("password", "weak", "The password does not meet the password rules.") from None
    return value, False


def _new_ref_id(role: str) -> str:
    from apps.reference.models import RefUser

    while True:
        candidate = f"{ROLE_PREFIX[role]}-{secrets.token_hex(6)}"
        if not RefUser.objects.filter(id=candidate).exists():
            return candidate


# ---------------------------------------------------------------- people


@transaction.atomic
def create_person(actor: Account, role: str, data: dict) -> dict[str, Any]:
    name = _clean_name(data)
    email = _clean_email(data.get("email"))
    institution_id = _clean_institution_id(data.get("institution_id"))
    faculty_id, major_id = _clean_structure(data.get("faculty_id"), data.get("major_id"))
    year = _clean_year(data.get("academic_year")) if role == "student" else None
    password, generated = _password(data.get("password"))
    courses = _course_grants(role, data)
    _check_unique_identity(email, institution_id)
    ref_id = _new_ref_id(role)
    try:
        with transaction.atomic():
            create_reference_user(ref_id, name, institution_id or None)
            account = provision_account(
                email=email, role=role, ref_user_id=ref_id, password=password,
                courses=[c["course_id"] for c in courses], actor=actor,
            )
            AcademicProfile.objects.create(
                account=account, tenant_id=require_tenant_id(), institution_id=institution_id,
                faculty_id=faculty_id, major_id=major_id, academic_year=year,
            )
    except IntegrityError:
        raise conflict("email", "duplicate", "An account with this email or institutional ID already exists.") from None
    except ValidationError as error:
        if hasattr(error, "error_dict"):
            details = {key: ["invalid"] for key in error.error_dict}
        else:  # password validators (e.g. too similar to the email or name) raise a plain list
            details = {"password": ["weak"]}
        raise AdminError(400, "validation_error", "The account could not be created.", details) from None
    for grant in courses:
        audit(actor, "admin.enrollment_added" if role == "student" else "admin.teaching_assigned", "course", audit_id(grant["course_id"]))
        if role == "instructor" and (grant["can_review"] or grant["can_publish"]):
            RefCourseAccess.objects.filter(user_id=ref_id, course_id=grant["course_id"]).update(
                can_review=grant["can_review"], can_publish=grant["can_publish"],
            )
    if role == "student":
        advisor_id = _clean_text(data.get("advisor_id"), "advisor_id", required=False)
        if advisor_id:
            assign_advisor(actor, advisor_id, [ref_id], replace_existing=True)
        plan = data.get("curriculum")
        if plan:
            if not isinstance(plan, dict) or not isinstance(plan.get("version"), int):
                raise invalid("curriculum", "invalid")
            assign_curriculum(actor, ref_id, _clean_text(plan.get("major_id"), "curriculum.major_id"), plan["version"])
    if role == "advisor":
        students = _id_list(data.get("student_ids"), "student_ids")
        if students:
            assign_advisor(actor, ref_id, students, replace_existing=False)
    return {"id": ref_id, "account_id": str(account.pk), "temporary_password": password if generated else None}


def _course_grants(role: str, data: dict) -> list[dict[str, Any]]:
    if role == "advisor":
        return []
    raw = data.get("courses")
    if raw is None:
        raw = [{"course_id": cid} for cid in _id_list(data.get("course_ids"), "course_ids")]
    if not isinstance(raw, list) or len(raw) > 50:
        raise invalid("courses", "invalid")
    grants, seen = [], set()
    for entry in raw:
        if not isinstance(entry, dict) or not isinstance(entry.get("course_id"), str):
            raise invalid("courses", "invalid")
        course_id = entry["course_id"]
        if course_id in seen:
            continue
        seen.add(course_id)
        require_course(course_id)
        grants.append({
            "course_id": course_id,
            "can_review": role == "instructor" and entry.get("can_review") is True,
            "can_publish": role == "instructor" and entry.get("can_publish") is True,
        })
    return grants


@transaction.atomic
def update_person(actor: Account, role: str, ref_user_id: str, data: dict) -> None:
    account, _ = person_account(ref_user_id, role)
    allowed = {"name_en", "name_ar", "email", "institution_id", "faculty_id", "major_id", "academic_year"}
    unknown = set(data) - allowed
    if unknown:
        raise AdminError(400, "validation_error", "Unknown fields.", {key: ["unknown_field"] for key in sorted(unknown)})
    profile, _ = AcademicProfile.objects.select_for_update().get_or_create(
        account=account, defaults={"tenant_id": require_tenant_id()},
    )
    email = _clean_email(data["email"]) if "email" in data else None
    institution_id = _clean_institution_id(data["institution_id"]) if "institution_id" in data else profile.institution_id
    _check_unique_identity(email, institution_id if "institution_id" in data else "", except_account=account)
    if "name_en" in data or "name_ar" in data:
        name = _clean_name({"name_en": data.get("name_en", account.display_name_en),
                            "name_ar": data.get("name_ar", account.display_name_ar)})
        account.display_name_en, account.display_name_ar = name["en"], name["ar"]
    if email is not None:
        account.university_email = email
    faculty_id, major_id = _clean_structure(data.get("faculty_id", profile.faculty_id), data.get("major_id", profile.major_id))
    profile.institution_id = institution_id
    profile.faculty_id, profile.major_id = faculty_id, major_id
    if role == "student" and "academic_year" in data:
        profile.academic_year = _clean_year(data["academic_year"])
    try:
        with transaction.atomic():
            account.save(update_fields=["display_name_en", "display_name_ar", "university_email"])
            profile.save()
    except IntegrityError:
        raise conflict("email", "duplicate", "This email or institutional ID is already in use.") from None
    audit(actor, "admin.account_updated", "account", account.pk)


def _guard_target(actor: Account, account: Account):
    if account.pk == actor.pk:
        raise AdminError(403, "forbidden", "You cannot change your own account here.")
    if (account.is_superuser or account.is_staff) and not actor.is_superuser:
        raise AdminError(403, "forbidden", "Only a superuser can change another administrator's account.")


@transaction.atomic
def set_person_active(actor: Account, role: str, ref_user_id: str, active: bool) -> None:
    account, member = person_account(ref_user_id, role)
    _guard_target(actor, account)
    Account.objects.filter(pk=account.pk).update(is_active=active)
    RefMembership.objects.filter(user_id=ref_user_id).update(active=active)
    # An inactive account fails authentication and its existing sessions stop resolving
    # (ModelBackend.get_user refuses inactive users); historical records stay untouched.
    audit(actor, "admin.account_activated" if active else "admin.account_deactivated", "account", account.pk)


@transaction.atomic
def reset_password(actor: Account, role: str, ref_user_id: str, value: Any) -> str | None:
    account, _ = person_account(ref_user_id, role)
    _guard_target(actor, account)
    password, generated = _password(value, account)
    account.set_password(password)
    account.save(update_fields=["password"])
    audit(actor, "admin.password_reset", "account", account.pk)
    return password if generated else None


# ---------------------------------------------------------------- enrollment, teaching, advising


def _require_people(ids: list[str], role: str, *, active_only: bool = True) -> None:
    members = RefMembership.objects.filter(user_id__in=ids, role=role)
    if active_only:
        members = members.filter(active=True)
    found = set(members.values_list("user_id", flat=True))
    missing = [i for i in ids if i not in found]
    if missing:
        raise AdminError(400, "validation_error", f"Unknown or inactive {role}.", {f"{role}_ids": ["unknown"]})


def _grant(user_id: str, course_id: str, role: str) -> str:
    """created | reactivated | unchanged | conflict (the person holds this course in another role)."""
    row = RefCourseAccess.objects.select_for_update().filter(user_id=user_id, course_id=course_id).first()
    if row is not None and row.access_role != role:
        return "conflict"
    if row is not None and row.active:
        return "unchanged"
    if row is not None:
        RefCourseAccess.objects.filter(user_id=user_id, course_id=course_id).update(active=True)
        return "reactivated"
    try:
        with transaction.atomic():
            RefCourseAccess(tenant_id=require_tenant_id(), user_id=user_id, course_id=course_id, access_role=role,
                            active=True, can_review=False, can_publish=False).save(force_insert=True)
    except IntegrityError:
        return _grant(user_id, course_id, role)  # a concurrent request inserted it first
    return "created"


def _summary():
    return {"created": 0, "reactivated": 0, "unchanged": 0, "conflicts": []}


@transaction.atomic
def enroll(actor: Account, student_ids: list[str], course_ids: list[str]) -> dict[str, Any]:
    if not student_ids or not course_ids:
        raise invalid("student_ids" if not student_ids else "course_ids", "required")
    _require_people(student_ids, "student")
    for course_id in course_ids:
        require_course(course_id)
    accounts = {a.ref_user_id: a for a in Account.objects.filter(ref_user_id__in=student_ids, is_active=True)}
    result = _summary()
    for student_id in student_ids:
        for course_id in course_ids:
            outcome = _grant(student_id, course_id, "student")
            if outcome == "conflict":
                result["conflicts"].append({"user_id": student_id, "course_id": course_id})
                continue
            result[outcome] += 1
            if student_id in accounts:
                # Same learner row provisioning creates; learning events still need the student's own consent.
                get_or_create_learner(accounts[student_id], course_id)
            if outcome != "unchanged":
                audit(actor, "admin.enrollment_added", "course", audit_id(course_id))
                if student_id in accounts:
                    audit(actor, "admin.enrollment_added", "account", accounts[student_id].pk)
    return result


def _revoke(user_ids: list[str], course_ids: list[str], role: str) -> int:
    rows = RefCourseAccess.objects.filter(user_id__in=user_ids, course_id__in=course_ids, access_role=role, active=True)
    return rows.update(active=False)


@transaction.atomic
def unenroll(actor: Account, student_ids: list[str], course_ids: list[str]) -> dict[str, int]:
    if not student_ids or not course_ids:
        raise invalid("student_ids" if not student_ids else "course_ids", "required")
    removed = _revoke(student_ids, course_ids, "student")
    if removed:
        for course_id in course_ids:
            audit(actor, "admin.enrollment_removed", "course", audit_id(course_id))
        for account in Account.objects.filter(ref_user_id__in=student_ids):
            audit(actor, "admin.enrollment_removed", "account", account.pk)
    return {"removed": removed}


@transaction.atomic
def assign_teaching(actor: Account, instructor_ids: list[str], course_ids: list[str], can_review: bool, can_publish: bool) -> dict[str, Any]:
    if not instructor_ids or not course_ids:
        raise invalid("instructor_ids" if not instructor_ids else "course_ids", "required")
    _require_people(instructor_ids, "instructor")
    for course_id in course_ids:
        require_course(course_id)
    result = _summary()
    for instructor_id in instructor_ids:
        for course_id in course_ids:
            outcome = _grant(instructor_id, course_id, "instructor")
            if outcome == "conflict":
                result["conflicts"].append({"user_id": instructor_id, "course_id": course_id})
                continue
            RefCourseAccess.objects.filter(user_id=instructor_id, course_id=course_id).update(
                can_review=can_review, can_publish=can_publish,
            )
            result[outcome] += 1
            audit(actor, "admin.teaching_assigned", "course", audit_id(course_id))
    return result


@transaction.atomic
def update_teaching(actor: Account, instructor_id: str, course_id: str, can_review: bool, can_publish: bool) -> None:
    rows = RefCourseAccess.objects.filter(user_id=instructor_id, course_id=course_id, access_role="instructor", active=True)
    if not rows.update(can_review=can_review, can_publish=can_publish):
        raise not_found("Teaching assignment not found.")
    audit(actor, "admin.teaching_updated", "course", audit_id(course_id))


@transaction.atomic
def remove_teaching(actor: Account, instructor_ids: list[str], course_ids: list[str]) -> dict[str, int]:
    if not instructor_ids or not course_ids:
        raise invalid("instructor_ids" if not instructor_ids else "course_ids", "required")
    rows = RefCourseAccess.objects.filter(user_id__in=instructor_ids, course_id__in=course_ids,
                                          access_role="instructor", active=True)
    removed = rows.update(active=False, can_review=False, can_publish=False)
    if removed:
        for course_id in course_ids:
            audit(actor, "admin.teaching_removed", "course", audit_id(course_id))
    return {"removed": removed}


@transaction.atomic
def assign_advisor(actor: Account, advisor_id: str, student_ids: list[str], *, replace_existing: bool) -> dict[str, int]:
    """Multiple advisors per student are allowed by the schema; replace_existing makes this the only active one."""
    if not student_ids:
        raise invalid("student_ids", "required")
    _require_people([advisor_id], "advisor")
    _require_people(student_ids, "student", active_only=False)
    tenant = require_tenant_id()
    replaced = 0
    if replace_existing:
        replaced = RefAdvisorAssignment.objects.filter(student_id__in=student_ids, active=True).exclude(
            advisor_id=advisor_id).update(active=False)
    assigned = 0
    for student_id in student_ids:
        row = RefAdvisorAssignment.objects.select_for_update().filter(advisor_id=advisor_id, student_id=student_id).first()
        if row is None:
            try:
                with transaction.atomic():
                    RefAdvisorAssignment(tenant_id=tenant, advisor_id=advisor_id, student_id=student_id,
                                         active=True).save(force_insert=True)
            except IntegrityError:
                RefAdvisorAssignment.objects.filter(advisor_id=advisor_id, student_id=student_id).update(active=True)
            assigned += 1
        elif not row.active:
            RefAdvisorAssignment.objects.filter(advisor_id=advisor_id, student_id=student_id).update(active=True)
            assigned += 1
    for account in Account.objects.filter(ref_user_id__in=student_ids):
        audit(actor, "admin.advisor_assigned", "account", account.pk)
    return {"assigned": assigned, "replaced": replaced}


@transaction.atomic
def remove_advisor(actor: Account, advisor_id: str, student_ids: list[str]) -> dict[str, int]:
    if not student_ids:
        raise invalid("student_ids", "required")
    removed = RefAdvisorAssignment.objects.filter(advisor_id=advisor_id, student_id__in=student_ids, active=True).update(active=False)
    if removed:
        for account in Account.objects.filter(ref_user_id__in=student_ids):
            audit(actor, "admin.advisor_removed", "account", account.pk)
    return {"removed": removed}


def assign_curriculum(actor: Account, student_id: str, major_id: str, version: int) -> dict[str, Any]:
    """Delegates to the existing curriculum service: append-only assignment rows, published versions only."""
    try:
        return academic.assign_curriculum(actor, student_id, major_id, version,
                                          audit=lambda action, account: audit(actor, action, "account", account.pk))
    except CatalogError as error:
        raise AdminError(error.status, error.code, error.message, error.details) from None


# ---------------------------------------------------------------- catalog


def _bilingual(value: Any, field: str, *, required: bool = True, maximum: int = 200) -> dict[str, str] | None:
    if value is None and not required:
        return None
    if not isinstance(value, dict):
        raise invalid(field, "invalid")
    en = _clean_text(value.get("en"), f"{field}.en", maximum=maximum, required=required)
    ar = _clean_text(value.get("ar"), f"{field}.ar", maximum=maximum, required=False)
    if not en and not ar:
        return None
    return {"en": en or ar, "ar": ar or en}


def _status(value: Any) -> str:
    if value not in ("active", "archived"):
        raise invalid("status", "invalid")
    return value


@transaction.atomic
def create_faculty(actor: Account, data: dict) -> str:
    repo = RecordRepository()
    repo.lock_catalog()
    name = _bilingual(data.get("name"), "name")
    if any(f.data.name.en.casefold() == name["en"].casefold() for f in repo.list_faculties()):
        raise conflict("name", "duplicate", "A faculty with this name already exists.")
    record_id = f"faculty:{secrets.token_hex(5)}"
    repo.create_faculty(record_id, {"name": name})
    audit(actor, "catalog.faculty_created", "faculty", audit_id(record_id))
    return record_id


@transaction.atomic
def update_faculty(actor: Account, faculty_id: str, data: dict) -> None:
    repo = RecordRepository()
    repo.lock_catalog()
    faculty = repo.get_faculty(faculty_id)
    if faculty is None:
        raise not_found("Faculty not found.")
    raw = to_json(faculty.data)
    if "name" in data:
        raw["name"] = _bilingual(data["name"], "name")
    if "status" in data:
        status = _status(data["status"])
        if status == "archived" and any(
            (m.data.extra.get("status") or "active") == "active" for m in repo.list_majors(faculty_id)
        ):
            raise conflict("status", "has_dependents", "Archive the faculty's active majors first.")
        raw["status"] = status
    repo.update_catalog_entry("faculty", faculty_id, raw)
    audit(actor, "catalog.faculty_updated", "faculty", audit_id(faculty_id))


@transaction.atomic
def create_major(actor: Account, data: dict) -> str:
    repo = RecordRepository()
    repo.lock_catalog()
    faculty_id = _clean_text(data.get("faculty_id"), "faculty_id")
    if repo.get_faculty(faculty_id) is None:
        raise invalid("faculty_id", "unknown")
    name = _bilingual(data.get("name"), "name")
    if any(m.data.name.en.casefold() == name["en"].casefold() for m in repo.list_majors(faculty_id)):
        raise conflict("name", "duplicate", "A major with this name already exists in the faculty.")
    record_id = f"major:{secrets.token_hex(5)}"
    repo.create_major(record_id, {"name": name, "facultyId": faculty_id})
    audit(actor, "catalog.major_created", "major", audit_id(record_id))
    return record_id


@transaction.atomic
def update_major(actor: Account, major_id: str, data: dict) -> None:
    repo = RecordRepository()
    repo.lock_catalog()
    major = repo.get_major(major_id)
    if major is None:
        raise not_found("Major not found.")
    raw = to_json(major.data)
    if "name" in data:
        raw["name"] = _bilingual(data["name"], "name")
    if "faculty_id" in data:
        faculty_id = _clean_text(data["faculty_id"], "faculty_id")
        if repo.get_faculty(faculty_id) is None:
            raise invalid("faculty_id", "unknown")
        raw["facultyId"] = faculty_id
    if "status" in data:
        status = _status(data["status"])
        if status == "archived" and any(
            (c.data.extra.get("status") or "active") == "active" for c in repo.list_courses(major_id=major_id)
        ):
            raise conflict("status", "has_dependents", "Archive or move the major's active courses first.")
        raw["status"] = status
    repo.update_catalog_entry("major", major_id, raw)
    audit(actor, "catalog.major_updated", "major", audit_id(major_id))


def _course_fields(data: dict, *, existing: dict | None, repo: RecordRepository, course_id: str | None) -> dict:
    raw = dict(existing or {})
    creating = existing is None
    if creating or "code" in data:
        code = _clean_text(data.get("code"), "code", maximum=20).upper()
        if not COURSE_CODE.fullmatch(code):
            raise invalid("code", "invalid", "Course codes look like CET351.")
        for other in repo.list_courses():
            if other.course_id != course_id and (other.data.code or "").strip().upper() == code:
                raise conflict("code", "duplicate", "A course with this code already exists.")
        raw["code"] = code
    if creating or "title" in data:
        raw["title"] = _bilingual(data.get("title"), "title")
    if "description" in data:
        description = _bilingual(data.get("description"), "description", required=False, maximum=1500)
        if description:
            raw["description"] = description
        else:
            raw.pop("description", None)
    if creating or "major_id" in data:
        major_id = _clean_text(data.get("major_id"), "major_id", required=False)
        if major_id and repo.get_major(major_id) is None:
            raise invalid("major_id", "unknown")
        raw["majorId"] = major_id or None
    for field, key, low, high in (("credit_hours", "creditHours", 0, 12), ("level", "level", 1, 7)):
        if field in data:
            value = data[field]
            if value in (None, ""):
                raw.pop(key, None)
            elif isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
                raise invalid(field, "invalid")
            else:
                raw[key] = value
    # The term lives in nb_course_term (see _course_term); drop the legacy record key.
    raw.pop("termCode", None)
    if creating or "open_enrollment" in data:
        value = data.get("open_enrollment")
        if value is None and creating:
            value = default_settings().default_open_enrollment
        if not isinstance(value, bool):
            raise invalid("open_enrollment", "invalid")
        raw["openEnrollment"] = value
    if creating or "status" in data:
        raw["status"] = _status(data.get("status", "active"))
    if "prerequisites" in data:
        prerequisites = _id_list(data["prerequisites"], "prerequisites", maximum=8)
        all_courses = {c.course_id: c for c in repo.list_courses() if c.course_id}
        if any(p not in all_courses or p == course_id for p in prerequisites):
            raise invalid("prerequisites", "unknown")
        links = {cid: list(c.data.prerequisites) for cid, c in all_courses.items()}
        links[course_id or "__new__"] = prerequisites
        if has_loop(links):
            raise conflict("prerequisites", "cycle", "These prerequisites would create a cycle.")
        raw["prerequisites"] = prerequisites
    return raw


def _semester_year(data: dict) -> tuple[str, int]:
    semester, year = data.get("semester"), data.get("year")
    if semester in (None, ""):
        raise invalid("semester", "required")
    if semester not in SEMESTERS:
        raise invalid("semester", "invalid")
    if year in (None, ""):
        raise invalid("year", "required")
    if isinstance(year, bool) or not isinstance(year, int) or not TERM_YEAR_MIN <= year <= TERM_YEAR_MAX:
        raise invalid("year", "invalid")
    return semester, year


def _course_term(data: dict, *, required: bool) -> AcademicTerm | None:
    """The term named by `term_id`, or by `year` and `semester`. It must already exist."""
    tenant = require_tenant_id()
    if data.get("term_id") not in (None, ""):
        try:
            return AcademicTerm.objects.get(tenant_id=tenant, pk=str(data["term_id"]))
        except (AcademicTerm.DoesNotExist, ValidationError, ValueError):
            raise invalid("term_id", "unknown") from None
    if not required and "semester" not in data and "year" not in data:
        return None
    semester, year = _semester_year(data)
    term = AcademicTerm.objects.filter(tenant_id=tenant, semester=semester, year=year).first()
    if term is None:
        raise invalid("term", "unknown", "This academic term does not exist yet. Create it under Academic Terms first.")
    return term


def _active_students(course_id: str) -> int:
    from apps.reference.models import RefCourseAccess

    return RefCourseAccess.objects.filter(course_id=course_id, access_role="student", active=True).count()


@transaction.atomic
def create_course(actor: Account, data: dict) -> str:
    repo = RecordRepository()
    repo.lock_catalog()
    term = _course_term(data, required=True)
    raw = _course_fields(data, existing=None, repo=repo, course_id=None)
    existing_ids = {c.course_id for c in repo.list_courses()}
    course_id = f"C{secrets.token_hex(4).upper()}"
    while course_id in existing_ids:
        course_id = f"C{secrets.token_hex(4).upper()}"
    try:
        repo.create_course(course_id, raw)
    except RecordValidationError:
        raise invalid("course", "invalid") from None
    term_links.link_course(course_id, term)
    audit(actor, "catalog.course_created", "course", audit_id(course_id))
    instructors = _id_list(data.get("instructor_ids"), "instructor_ids", maximum=20)
    if instructors:
        assign_teaching(actor, instructors, [course_id], can_review=True, can_publish=False)
    return course_id


@transaction.atomic
def update_course(actor: Account, course_id: str, data: dict) -> None:
    repo = RecordRepository()
    repo.lock_catalog()
    course = repo.get_course(course_id)
    if course is None:
        raise not_found("Course not found.")
    term = _course_term(data, required=False)
    raw = _course_fields(data, existing=to_json(course.data), repo=repo, course_id=course_id)
    current = term_links.course_term_objects([course_id]).get(course_id)
    moving = term is not None and (current is None or current.pk != term.pk)
    if moving and current is not None and _active_students(course_id) and data.get("confirm_term_change") is not True:
        # Enrollments are kept as they are; moving the course is an explicit decision.
        raise conflict("term", "confirm_required", "Students are enrolled in this course. Confirm to move it to another term.")
    try:
        repo.update_course(course_id, raw)
    except RecordValidationError:
        raise invalid("course", "invalid") from None
    if moving:
        term_links.link_course(course_id, term)
        audit(actor, "catalog.course_term_changed", "course", audit_id(course_id))
    audit(actor, "catalog.course_updated", "course", audit_id(course_id))


# ---------------------------------------------------------------- academic terms


def _date(value: Any, field: str, *, required: bool = True) -> date | None:
    if value in (None, ""):
        if required:
            raise invalid(field, "required")
        return None
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise invalid(field, "invalid") from None


def _term_values(data: dict, term: AcademicTerm | None) -> dict:
    """Validated term fields. A term is identified by semester and year; code, names and the
    academic-year label are derived from them, so they cannot drift apart."""
    values: dict[str, Any] = {}
    creating = term is None
    if creating or "semester" in data or "year" in data:
        semester, year = _semester_year({"semester": data.get("semester", getattr(term, "semester", None)),
                                         "year": data.get("year", getattr(term, "year", None))})
        if creating or (semester, year) != (term.semester, term.year):
            if not creating and CourseTerm.objects.filter(term=term).exists():
                raise conflict("term", "has_courses", "Move this term's courses to another term before changing its semester or year.")
            values.update(semester=semester, year=year, **term_links.derived_fields(semester, year))
    for field in ("starts_on", "ends_on"):
        if creating or field in data:
            values[field] = _date(data.get(field), field)
    for field in ("registration_opens_on", "registration_closes_on"):
        if field in data:
            values[field] = _date(data.get(field), field, required=False)
    if "status" in data:
        if data["status"] not in ("upcoming", "active", "completed", "archived"):
            raise invalid("status", "invalid")
        values["status"] = data["status"]
    if "enrollment_open" in data:
        if not isinstance(data["enrollment_open"], bool):
            raise invalid("enrollment_open", "invalid")
        values["enrollment_open"] = data["enrollment_open"]
    merged = {f: values.get(f, getattr(term, f, None)) for f in ("starts_on", "ends_on", "registration_opens_on", "registration_closes_on")}
    if merged["starts_on"] and merged["ends_on"] and merged["ends_on"] <= merged["starts_on"]:
        raise invalid("ends_on", "before_start", "The term must end after it starts.")
    if merged["registration_opens_on"] and merged["registration_closes_on"] and merged["registration_closes_on"] < merged["registration_opens_on"]:
        raise invalid("registration_closes_on", "before_open", "Registration must close after it opens.")
    return values


def _term_taken(values: dict, exclude: AcademicTerm | None = None) -> bool:
    if "semester" not in values:
        return False
    rows = AcademicTerm.objects.filter(tenant_id=require_tenant_id())
    rows = rows.filter(Q(semester=values["semester"], year=values["year"]) | Q(code=values["code"]))
    return rows.exclude(pk=exclude.pk if exclude else None).exists()


@transaction.atomic
def create_term(actor: Account, data: dict) -> AcademicTerm:
    values = _term_values(data, None)
    if _term_taken(values):
        raise conflict("term", "duplicate", "This academic term already exists.")
    try:
        with transaction.atomic():
            term = AcademicTerm.objects.create(tenant_id=require_tenant_id(), **values)
    except IntegrityError:
        raise conflict("term", "duplicate", "This academic term already exists.") from None
    audit(actor, "term.created", "term", term.pk)
    return term


def get_term(term_id: str) -> AcademicTerm:
    try:
        return AcademicTerm.objects.select_for_update().get(tenant_id=require_tenant_id(), pk=term_id)
    except (AcademicTerm.DoesNotExist, ValidationError, ValueError):
        raise not_found("Term not found.") from None


@transaction.atomic
def update_term(actor: Account, term_id: str, data: dict) -> AcademicTerm:
    term = get_term(term_id)
    values = _term_values(data, term)
    if values.get("status") == "archived" and term.is_current:
        raise conflict("status", "current", "Choose another current term before archiving this one.")
    if _term_taken(values, exclude=term):
        raise conflict("term", "duplicate", "This academic term already exists.")
    for key, value in values.items():
        setattr(term, key, value)
    try:
        with transaction.atomic():
            term.save()
    except IntegrityError:
        raise conflict("term", "duplicate", "This academic term already exists.") from None
    audit(actor, "term.updated", "term", term.pk)
    return term


@transaction.atomic
def set_current_term(actor: Account, term_id: str) -> AcademicTerm:
    term = get_term(term_id)
    if term.status == "archived":
        raise conflict("status", "archived", "An archived term cannot be the current term.")
    AcademicTerm.objects.filter(tenant_id=require_tenant_id(), is_current=True).exclude(pk=term.pk).update(is_current=False)
    term.is_current = True
    if term.status == "upcoming":
        term.status = "active"
    term.save()
    audit(actor, "term.current_set", "term", term.pk)
    return term


# ---------------------------------------------------------------- settings


def default_settings() -> InstitutionSettings:
    tenant = require_tenant_id()
    return InstitutionSettings.objects.filter(tenant_id=tenant).first() or InstitutionSettings(tenant_id=tenant)


@transaction.atomic
def update_settings(actor: Account, data: dict) -> InstitutionSettings:
    allowed = {"name_en", "name_ar", "default_language", "default_open_enrollment"}
    unknown = set(data) - allowed
    if unknown:
        raise AdminError(400, "validation_error", "Unknown fields.", {key: ["unknown_field"] for key in sorted(unknown)})
    row, _ = InstitutionSettings.objects.select_for_update().get_or_create(tenant_id=require_tenant_id())
    for field in ("name_en", "name_ar"):
        if field in data:
            setattr(row, field, _clean_text(data[field], field, required=False))
    if "default_language" in data:
        if data["default_language"] not in ("en", "ar"):
            raise invalid("default_language", "invalid")
        row.default_language = data["default_language"]
    if "default_open_enrollment" in data:
        if not isinstance(data["default_open_enrollment"], bool):
            raise invalid("default_open_enrollment", "invalid")
        row.default_open_enrollment = data["default_open_enrollment"]
    row.updated_by = actor
    row.save()
    audit(actor, "settings.updated", "settings", require_tenant_id())
    return row


@transaction.atomic
def change_own_password(account: Account, current: Any, new: Any) -> None:
    if not isinstance(current, str) or not account.check_password(current):
        raise invalid("current_password", "incorrect", "The current password is incorrect.")
    password, generated = _password(new, account)
    if generated:
        raise invalid("new_password", "required")
    account.set_password(password)
    account.save(update_fields=["password"])
    audit(account, "admin.password_changed", "account", account.pk)


# ---------------------------------------------------------------- administrators and groups


def _super_holders() -> Q:
    return Q(is_superuser=True) | Q(groups__name=SUPER_GROUP)


def _active_super_count(excluding: Account | None = None) -> int:
    rows = Account.objects.filter(is_active=True, is_staff=True).filter(_super_holders())
    if excluding is not None:
        rows = rows.exclude(pk=excluding.pk)
    return rows.distinct().count()


def _grantable(actor: Account, names: list[str]) -> list[Group]:
    held = set(capabilities_of(actor))
    groups = []
    for name in names:
        if name not in GROUPS:
            raise invalid("groups", "unknown")
        if not set(GROUPS[name]) <= held:
            raise AdminError(403, "forbidden", "You cannot grant a group with permissions you do not hold.")
        groups.append(Group.objects.get(name=name))
    return groups


@transaction.atomic
def create_administrator(actor: Account, data: dict) -> dict[str, Any]:
    name = _clean_name(data)
    email = _clean_email(data.get("email"))
    names = data.get("groups")
    if not isinstance(names, list) or not names:
        raise invalid("groups", "required")
    groups = _grantable(actor, names)
    password, generated = _password(data.get("password"))
    _check_unique_identity(email, "")
    from apps.reference.models import RefUser

    ref_id = f"adm-{secrets.token_hex(6)}"
    while RefUser.objects.filter(id=ref_id).exists():
        ref_id = f"adm-{secrets.token_hex(6)}"
    try:
        with transaction.atomic():
            create_reference_user(ref_id, name)
            account = Account.objects.create_user(
                university_email=email, password=password, ref_user_id=ref_id, is_staff=True,
                display_name_en=name["en"], display_name_ar=name["ar"],
            )
    except IntegrityError:
        raise conflict("email", "duplicate", "An account with this university email already exists.") from None
    except ValidationError:
        raise invalid("password", "weak", "The password does not meet the password rules.") from None
    account.groups.set(groups)
    audit(actor, "account.create", "account", account.pk)
    audit(actor, "admin.groups_changed", "account", account.pk)
    return {"account_id": str(account.pk), "temporary_password": password if generated else None}


def _admin_target(actor: Account, account_id: str) -> Account:
    try:
        account = Account.objects.select_for_update().get(pk=account_id, is_staff=True)
    except (Account.DoesNotExist, ValidationError, ValueError):
        raise not_found("Administrator not found.") from None
    if account.pk == actor.pk:
        raise AdminError(403, "forbidden", "You cannot change your own administrator access.")
    if account.is_superuser and not actor.is_superuser:
        raise AdminError(403, "forbidden", "Only a superuser can change a superuser.")
    return account


@transaction.atomic
def set_administrator_groups(actor: Account, account_id: str, names: Any) -> None:
    if not isinstance(names, list):
        raise invalid("groups", "invalid")
    account = _admin_target(actor, account_id)
    wanted = _grantable(actor, list(dict.fromkeys(names)))
    current = set(account.groups.filter(name__in=GROUPS).values_list("name", flat=True))
    # The actor must also hold everything a removed group grants: no one strips powers they lack.
    for name in current - {g.name for g in wanted}:
        _grantable(actor, [name])
    if SUPER_GROUP in current and SUPER_GROUP not in {g.name for g in wanted} and not account.is_superuser:
        if _active_super_count(excluding=account) == 0:
            raise conflict("groups", "last_super_admin", "At least one active Super Admin must remain.")
    keep = list(account.groups.exclude(name__in=GROUPS))
    account.groups.set(keep + wanted)
    audit(actor, "admin.groups_changed", "account", account.pk)


@transaction.atomic
def set_administrator_active(actor: Account, account_id: str, active: bool) -> None:
    account = _admin_target(actor, account_id)
    if not active and _active_super_count(excluding=account) == 0 and (
        account.is_superuser or account.groups.filter(name=SUPER_GROUP).exists()
    ):
        raise conflict("active", "last_super_admin", "At least one active Super Admin must remain.")
    for name in account.groups.filter(name__in=GROUPS).values_list("name", flat=True):
        _grantable(actor, [name])
    Account.objects.filter(pk=account.pk).update(is_active=active)
    audit(actor, "admin.account_activated" if active else "admin.account_deactivated", "account", account.pk)


def ensure_groups() -> None:
    """Idempotent: the three admin groups with exactly their capabilities (used by migration and command)."""
    from django.contrib.auth.models import Permission
    from django.contrib.contenttypes.models import ContentType

    content_type, _ = ContentType.objects.get_or_create(app_label=APP, model="institutionsettings")
    perms = {}
    for code, label in CAPABILITIES.items():
        perms[code], _ = Permission.objects.get_or_create(content_type=content_type, codename=code, defaults={"name": label})
    for name, codes in GROUPS.items():
        group, _ = Group.objects.get_or_create(name=name)
        group.permissions.set([perms[c] for c in codes])
