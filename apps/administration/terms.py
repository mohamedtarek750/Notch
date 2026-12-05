"""Academic terms: the single source for the platform's current term and each course's term.

Every portal reads the current term from `current_term()` (GET /api/v1/academic-terms/current) and a
course's term from `course_terms()`. Every course writer links a new course with `link_course()`
in the same transaction, so no course is left without a term.
"""

from typing import Any, Iterable

from apps.reference.managers import require_tenant_id

from .models import SEMESTERS, AcademicTerm, CourseTerm

SEMESTER_NAMES = {"fall": ("Fall", "خريف"), "spring": ("Spring", "ربيع"), "summer": ("Summer", "صيف")}


class TermError(Exception):
    """A course would be left without a valid term. Callers map it to their own error type."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def derived_fields(semester: str, year: int) -> dict[str, Any]:
    """Code, names and academic-year label of a term, all derived from semester and year."""
    en, ar = SEMESTER_NAMES[semester]
    # Fall opens an academic year; Spring and Summer close the one that began the previous Fall.
    start = year if semester == "fall" else year - 1
    return {"code": f"{semester}-{year}", "name_en": f"{en} {year}", "name_ar": f"{ar} {year}",
            "academic_year": f"{start}/{start + 1}"}


def sort_key(term: AcademicTerm) -> tuple[int, int]:
    return term.year, SEMESTERS.index(term.semester)


def term_payload(term: AcademicTerm | None) -> dict[str, Any] | None:
    """The term as every API returns it. Labels are built by the client from semester and year."""
    if term is None:
        return None
    return {"id": str(term.pk), "code": term.code, "semester": term.semester, "year": term.year,
            "name": {"en": term.name_en, "ar": term.name_ar}, "is_current": term.is_current}


def current_term() -> AcademicTerm | None:
    return AcademicTerm.objects.filter(tenant_id=require_tenant_id(), is_current=True).first()


def course_term_objects(course_ids: Iterable[str] | None = None) -> dict[str, AcademicTerm]:
    rows = CourseTerm.objects.filter(tenant_id=require_tenant_id()).select_related("term")
    if course_ids is not None:
        rows = rows.filter(course_id__in=list(course_ids))
    return {row.course_id: row.term for row in rows}


def course_terms(course_ids: Iterable[str] | None = None) -> dict[str, dict[str, Any]]:
    return {cid: term_payload(term) for cid, term in course_term_objects(course_ids).items()}


def link_course(course_id: str, term: AcademicTerm) -> None:
    """Set the course's term (insert or move). Callers check permission and audit the change."""
    CourseTerm.objects.update_or_create(tenant_id=require_tenant_id(), course_id=course_id, defaults={"term": term})


def link_new_course(course_id: str) -> AcademicTerm:
    """Link a course created outside the Admin Portal to the current term; there must be one."""
    term = current_term()
    if term is None:
        raise TermError("no_current_term", "No current academic term is set. An administrator must set one first.")
    link_course(course_id, term)
    return term
