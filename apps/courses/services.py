"""Catalog service layer (faculty -> major -> course, study map, prerequisites, unionTree).

No DRF dependency. All database access goes through apps.reference repositories and
models inside an active tenant_context().
"""

import base64
import binascii
import re
import secrets
from collections import defaultdict
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from typing import Any

from django.db import transaction

from apps.reference.managers import require_tenant_id
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefEvidenceChunk,
    RefMaterialVersion,
)
from apps.reference.records import RecordRepository, TypedRecord
from apps.reference.schemas import CourseData, FacultyData, MajorData, to_json

from .domain import (
    FINISHED_SHARE,
    Standing,
    compute_standing,
    derive_course_code,
    has_loop,
    locked_courses,
    titles_conflict,
)

__all__ = [
    "FINISHED_SHARE",
    "CatalogContext",
    "CatalogError",
    "Standing",
    "assign_course_major",
    "catalog",
    "catalogAction",
    "catalog_action",
    "compute_standing",
    "create_course",
    "create_faculty",
    "create_major",
    "derive_course_code",
    "get_study_map",
    "has_loop",
    "import_study_map",
    "list_faculties",
    "list_visible_courses",
    "noop_audit",
    "set_course_prerequisites",
    "unionTree",
    "union_tree",
]


VALID_ROLES = frozenset({"student", "instructor", "advisor"})
AuditCallback = Callable[[str, str, str], None]
_CURSOR_PREFIX = "course:"
_PDF_SUFFIX_RE = re.compile(r"\.pdf$", re.IGNORECASE)


def noop_audit(actor_id: str, action: str, entity_id: str) -> None:
    return None


class CatalogError(Exception):
    """Domain/service error mapped cleanly to API status codes and error payloads."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        details: dict[str, list[str]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


@dataclass(frozen=True)
class CatalogContext:
    user_id: str
    role: str
    course_id: str | None = None


def _as_context(ctx: CatalogContext | Mapping[str, Any]) -> CatalogContext:
    if isinstance(ctx, CatalogContext):
        out = ctx
    elif isinstance(ctx, Mapping):
        user_id = ctx.get("user_id") if "user_id" in ctx else ctx.get("userId")
        course_id = ctx.get("course_id") if "course_id" in ctx else ctx.get("courseId")
        out = CatalogContext(
            user_id=user_id if isinstance(user_id, str) else "",
            role=ctx.get("role") if isinstance(ctx.get("role"), str) else "",
            course_id=course_id if isinstance(course_id, str) or course_id is None else "",
        )
    else:
        raise CatalogError(400, "validation_error", "Invalid actor context.")

    if not out.user_id.strip() or out.role not in VALID_ROLES:
        raise CatalogError(400, "validation_error", "Invalid actor context.")
    return out


def _validation_error(field: str, code: str, message: str) -> CatalogError:
    return CatalogError(400, "validation_error", message, {field: [code]})


def _check_exact_keys(
    raw: Any,
    required: set[str],
    optional: set[str] | None = None,
    *,
    field: str = "body",
) -> dict[str, Any]:
    if not isinstance(raw, Mapping):
        raise _validation_error(field, "invalid_type", f"{field} must be an object.")
    allowed = required | (optional or set())
    unknown = sorted(set(raw.keys()) - allowed)
    if unknown:
        raise CatalogError(
            400,
            "validation_error",
            f"Unknown field(s): {', '.join(unknown)}.",
            {k: ["unknown_field"] for k in unknown},
        )
    missing = sorted(k for k in required if k not in raw)
    if missing:
        raise CatalogError(
            400,
            "validation_error",
            f"Missing required field(s): {', '.join(missing)}.",
            {k: ["required"] for k in missing},
        )
    return dict(raw)


def _clean_string(
    value: Any,
    field: str,
    *,
    min_len: int = 1,
    max_len: int = 160,
) -> str:
    if not isinstance(value, str):
        raise _validation_error(field, "invalid_type", f"{field} must be a string.")
    trimmed = value.strip()
    if not (min_len <= len(trimmed) <= max_len):
        raise _validation_error(
            field,
            "invalid_length",
            f"{field} must be between {min_len} and {max_len} characters.",
        )
    return trimmed


def _clean_bilingual(value: Any, field: str) -> dict[str, str]:
    obj = _check_exact_keys(value, {"ar", "en"}, field=field)
    return {
        "ar": _clean_string(obj["ar"], f"{field}.ar", min_len=1, max_len=1500),
        "en": _clean_string(obj["en"], f"{field}.en", min_len=1, max_len=1500),
    }


def _clean_study_map_terms(terms: Any) -> list[dict[str, Any]]:
    if not isinstance(terms, list) or not (1 <= len(terms) <= 16):
        raise _validation_error("terms", "invalid_length", "terms must contain 1 to 16 entries.")
    cleaned_terms: list[dict[str, Any]] = []
    seen_codes: set[str] = set()
    for t_idx, raw_term in enumerate(terms):
        term_obj = _check_exact_keys(raw_term, {"label", "courses"}, field=f"terms[{t_idx}]")
        label = _clean_string(
            term_obj["label"], f"terms[{t_idx}].label", min_len=1, max_len=60
        )
        raw_courses = term_obj["courses"]
        if not isinstance(raw_courses, list) or not (1 <= len(raw_courses) <= 20):
            raise _validation_error(
                f"terms[{t_idx}].courses",
                "invalid_length",
                "Each term must list 1 to 20 courses.",
            )
        cleaned_courses: list[dict[str, Any]] = []
        for c_idx, raw_course in enumerate(raw_courses):
            c_path = f"terms[{t_idx}].courses[{c_idx}]"
            c_obj = _check_exact_keys(raw_course, {"code", "title", "requires"}, field=c_path)
            code = _clean_string(c_obj["code"], f"{c_path}.code", min_len=2, max_len=20)
            upper_code = code.upper()
            if upper_code in seen_codes:
                raise _validation_error(
                    "terms", "duplicate_code", f"Duplicate course code {code!r} in study map."
                )
            seen_codes.add(upper_code)
            title = _clean_string(c_obj["title"], f"{c_path}.title", min_len=2, max_len=120)
            raw_reqs = c_obj["requires"]
            if not isinstance(raw_reqs, list) or len(raw_reqs) > 8:
                raise _validation_error(
                    f"{c_path}.requires",
                    "invalid_length",
                    "requires must be a list of at most 8 course codes.",
                )
            reqs = [
                _clean_string(r, f"{c_path}.requires[{r_idx}]", min_len=2, max_len=20)
                for r_idx, r in enumerate(raw_reqs)
            ]
            cleaned_courses.append({"code": code, "title": title, "requires": reqs})
        cleaned_terms.append({"label": label, "courses": cleaned_courses})
    return cleaned_terms


def _publishable_course_ids(ctx: CatalogContext) -> set[str]:
    return set(
        RefCourseAccess.objects.filter(
            user_id=ctx.user_id,
            access_role="instructor",
            active=True,
            can_publish=True,
        ).values_list("course_id", flat=True)
    )


def _require_publisher(ctx: CatalogContext) -> None:
    if ctx.role != "instructor" or not _publishable_course_ids(ctx):
        raise CatalogError(404, "not_found", "Not found.")



def _accessible_course_ids(ctx: CatalogContext) -> set[str]:
    direct = set(
        RefCourseAccess.objects.filter(user_id=ctx.user_id, active=True).values_list(
            "course_id", flat=True
        )
    )
    if ctx.role == "advisor":
        student_ids = list(
            RefAdvisorAssignment.objects.filter(
                advisor_id=ctx.user_id, active=True
            ).values_list("student_id", flat=True)
        )
        if student_ids:
            assigned_courses = RefCourseAccess.objects.filter(
                user_id__in=student_ids,
                access_role="student",
                active=True,
            ).values_list("course_id", flat=True)
            direct.update(assigned_courses)
    return direct


def _serialize_major(rec: TypedRecord[MajorData]) -> dict[str, Any]:
    return {
        "id": rec.id,
        "faculty_id": rec.data.facultyId,
        "name": {"ar": rec.data.name.ar, "en": rec.data.name.en},
    }


def _serialize_faculty(
    rec: TypedRecord[FacultyData], majors_by_faculty: Mapping[str, list[dict[str, Any]]]
) -> dict[str, Any]:
    return {
        "id": rec.id,
        "name": {"ar": rec.data.name.ar, "en": rec.data.name.en},
        "majors": list(majors_by_faculty.get(rec.id, ())),
    }


def _visible_course_ids(repo: RecordRepository, actor: CatalogContext) -> set[str]:
    """Courses the actor may know exist: theirs, or open for enrollment (GET /courses rule)."""
    return _accessible_course_ids(actor) | {
        c.course_id for c in repo.list_courses() if c.course_id and c.data.openEnrollment
    }


def _course_terms(course_ids: Collection[str] | None = None) -> dict[str, Any]:
    """Each course's academic term (apps.administration.terms is the single source)."""
    from apps.administration import terms

    return terms.course_terms(course_ids)


def _link_new_course(course_id: str) -> None:
    """A course created here belongs to the platform's current term; there must be one."""
    from apps.administration import terms

    try:
        terms.link_new_course(course_id)
    except terms.TermError as error:
        raise CatalogError(409, error.code, error.message) from None


def _serialize_course(
    rec: TypedRecord[CourseData],
    valid_major_ids: Collection[str],
    visible_ids: Collection[str] | None,
    terms: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """`visible_ids` filters prerequisites so a closed course the caller cannot see is never
    named; None means the list is the caller's own input echoed back (no stored ids).
    `terms` is a preloaded course_id -> term map for lists; without it the term is looked up."""
    course_id = rec.course_id or ""
    major_id = rec.data.majorId if rec.data.majorId in valid_major_ids else None
    if terms is None:
        terms = _course_terms([course_id])
    return {
        "id": course_id,
        "code": rec.data.code or course_id,
        "title": {"ar": rec.data.title.ar, "en": rec.data.title.en},
        "major_id": major_id,
        "prerequisites": [
            p for p in rec.data.prerequisites if visible_ids is None or p in visible_ids
        ],
        "open_enrollment": bool(rec.data.openEnrollment),
        "term": terms.get(course_id),
    }


def _valid_major_ids(repo: RecordRepository) -> set[str]:
    return {m.id for m in repo.list_majors()}


def _grant_creator_access(user_id: str, course_id: str) -> None:
    if not RefCourseAccess.objects.filter(user_id=user_id, course_id=course_id).exists():
        RefCourseAccess(
            tenant_id=require_tenant_id(),
            user_id=user_id,
            course_id=course_id,
            access_role="instructor",
            active=True,
            can_review=True,
            can_publish=True,
        ).save(force_insert=True)


def list_faculties() -> list[dict[str, Any]]:
    """Return faculties with their nested majors (GET /catalog/faculties)."""
    repo = RecordRepository()
    faculties = repo.list_faculties()
    majors_by_faculty: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for major in repo.list_majors():
        majors_by_faculty[major.data.facultyId].append(_serialize_major(major))
    return [_serialize_faculty(f, majors_by_faculty) for f in faculties]


def catalog(
    ctx: CatalogContext | Mapping[str, Any],
    *,
    standing: Mapping[str, Standing | Mapping[str, Any]] | None = None,
    unlocked: Collection[str] | None = None,
) -> dict[str, Any]:
    """Port of reference catalog.ts `catalog()`, adapted to v1 contracts and rulings."""
    actor = _as_context(ctx)
    repo = RecordRepository()
    majors_raw = repo.list_majors()
    majors = [_serialize_major(m) for m in majors_raw]
    valid_majors = {m["id"] for m in majors}
    majors_by_faculty: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in majors:
        majors_by_faculty[m["faculty_id"]].append(m)
    faculties = [_serialize_faculty(f, majors_by_faculty) for f in repo.list_faculties()]

    all_courses = [c for c in repo.list_courses() if c.course_id]
    accessible = _accessible_course_ids(actor)
    open_ids = {c.course_id for c in all_courses if c.data.openEnrollment}
    course_terms = _course_terms()
    courses = [
        _serialize_course(c, valid_majors, accessible | open_ids, course_terms)
        for c in all_courses
        if c.course_id in accessible
    ]

    if actor.role == "student":
        prereq_map = {c.course_id: list(c.data.prerequisites) for c in all_courses if c.course_id}
        # Name only courses the actor can see (theirs or open for enrollment): a locked id
        # elsewhere would reveal that a closed course exists.
        visible = accessible | {c.course_id for c in all_courses if c.data.openEnrollment}
        locked = sorted(locked_courses(prereq_map, standing=standing, unlocked=unlocked) & visible)
    else:
        locked = []

    return {
        "current": actor.course_id,
        "faculties": faculties,
        "majors": majors,
        "courses": courses,
        "locked": locked,
    }


def _encode_cursor(course_id: str) -> str:
    raw = f"{_CURSOR_PREFIX}{course_id}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_cursor(cursor: str) -> str:
    if not isinstance(cursor, str) or not cursor.strip():
        raise _validation_error("cursor", "invalid_cursor", "Invalid pagination cursor.")
    padded = cursor + "=" * (-len(cursor) % 4)
    try:
        decoded = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
    except (binascii.Error, UnicodeError) as exc:
        raise _validation_error("cursor", "invalid_cursor", "Invalid pagination cursor.") from exc
    if not decoded.startswith(_CURSOR_PREFIX):
        raise _validation_error("cursor", "invalid_cursor", "Invalid pagination cursor.")
    course_id = decoded[len(_CURSOR_PREFIX) :]
    if not course_id:
        raise _validation_error("cursor", "invalid_cursor", "Invalid pagination cursor.")
    return course_id


def list_visible_courses(
    ctx: CatalogContext | Mapping[str, Any],
    *,
    limit: int = 50,
    cursor: str | None = None,
) -> dict[str, Any]:
    """Paginated courses visible to caller: enrolled/taught/assigned + open_enrollment."""
    actor = _as_context(ctx)
    if isinstance(limit, bool) or not isinstance(limit, int) or not (1 <= limit <= 200):
        raise _validation_error("limit", "invalid_limit", "limit must be between 1 and 200.")

    repo = RecordRepository()
    valid_majors = _valid_major_ids(repo)
    all_courses = repo.list_courses()
    accessible = _accessible_course_ids(actor)
    visible_ids = accessible | {c.course_id for c in all_courses if c.data.openEnrollment}
    course_terms = _course_terms()
    visible = [
        _serialize_course(c, valid_majors, visible_ids, course_terms)
        for c in all_courses
        if c.course_id and c.course_id in visible_ids
    ]

    start_idx = 0
    if cursor is not None:
        after_id = _decode_cursor(cursor)
        positions = [idx for idx, item in enumerate(visible) if item["id"] == after_id]
        if not positions:
            raise _validation_error("cursor", "invalid_cursor", "Cursor target not found.")
        start_idx = positions[0] + 1

    slice_items = visible[start_idx : start_idx + limit]
    has_more = (start_idx + limit) < len(visible)
    next_cursor = _encode_cursor(slice_items[-1]["id"]) if (has_more and slice_items) else None
    return {"items": slice_items, "next_cursor": next_cursor}


def create_faculty(
    ctx: CatalogContext | Mapping[str, Any],
    name: Mapping[str, Any],
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_name = _clean_bilingual(name, "name")
    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        record_id = f"faculty:{secrets.token_hex(5)}"
        rec = repo.create_faculty(record_id, {"name": clean_name})
        audit(actor.user_id, "catalog.faculty_created", record_id)
    return _serialize_faculty(rec, {})


def create_major(
    ctx: CatalogContext | Mapping[str, Any],
    faculty_id: Any,
    name: Mapping[str, Any],
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_faculty_id = _clean_string(faculty_id, "faculty_id", min_len=1, max_len=160)
    clean_name = _clean_bilingual(name, "name")
    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        if repo.get_faculty(clean_faculty_id) is None:
            raise CatalogError(404, "not_found", "Faculty not found.")
        record_id = f"major:{secrets.token_hex(5)}"
        rec = repo.create_major(
            record_id, {"name": clean_name, "facultyId": clean_faculty_id}
        )
        audit(actor.user_id, "catalog.major_created", record_id)
    return _serialize_major(rec)


def create_course(
    ctx: CatalogContext | Mapping[str, Any],
    major_id: Any,
    title: Mapping[str, Any],
    code: str | None = None,
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_major_id = _clean_string(major_id, "major_id", min_len=1, max_len=160)
    clean_title = _clean_bilingual(title, "title")
    clean_code = (
        _clean_string(code, "code", min_len=2, max_len=20)
        if code is not None
        else derive_course_code(clean_title["en"])
    )

    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        if repo.get_major(clean_major_id) is None:
            raise CatalogError(404, "not_found", "Major not found.")
        siblings = repo.list_courses(major_id=clean_major_id)
        for sib in siblings:
            if sib.data.code.strip().upper() == clean_code.upper() or titles_conflict(
                sib.data.title.ar,
                sib.data.title.en,
                clean_title["ar"],
                clean_title["en"],
            ):
                raise CatalogError(
                    409,
                    "conflict",
                    "A course with this code or title already exists in the major.",
                )
        course_id = f"C{secrets.token_hex(4).upper()}"
        rec = repo.create_course(
            course_id,
            {
                "code": clean_code,
                "title": clean_title,
                "majorId": clean_major_id,
                "openEnrollment": True,
            },
        )
        _link_new_course(course_id)
        _grant_creator_access(actor.user_id, course_id)
        audit(actor.user_id, "catalog.course_created", course_id)
        valid_majors = _valid_major_ids(repo)
    return _serialize_course(rec, valid_majors, None)  # new course: no stored prerequisites


def assign_course_major(
    ctx: CatalogContext | Mapping[str, Any],
    course_id: Any,
    major_id: Any,
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_course_id = _clean_string(course_id, "course_id", min_len=1, max_len=160)
    clean_major_id = _clean_string(major_id, "major_id", min_len=1, max_len=160)

    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        if repo.get_major(clean_major_id) is None:
            raise CatalogError(404, "not_found", "Major not found.")
        existing = repo.get_course(clean_course_id)
        if existing is None or clean_course_id not in _publishable_course_ids(actor):
            raise CatalogError(404, "not_found", "Course not found.")

        raw_data = to_json(existing.data)
        raw_data["majorId"] = clean_major_id
        updated = repo.update_course(clean_course_id, raw_data)
        if updated is None:
            raise CatalogError(404, "not_found", "Course not found.")
        audit(actor.user_id, "catalog.course_assigned", clean_course_id)
        valid_majors = _valid_major_ids(repo)
        visible_ids = _visible_course_ids(repo, actor)
    return _serialize_course(updated, valid_majors, visible_ids)


def set_course_prerequisites(
    ctx: CatalogContext | Mapping[str, Any],
    course_id: Any,
    prerequisites: Any,
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_course_id = _clean_string(course_id, "course_id", min_len=1, max_len=160)
    if not isinstance(prerequisites, list) or len(prerequisites) > 8:
        raise _validation_error(
            "prerequisites",
            "invalid_length",
            "prerequisites must be a list of at most 8 course ids.",
        )
    clean_prereqs = [
        _clean_string(p, f"prerequisites[{idx}]", min_len=1, max_len=160)
        for idx, p in enumerate(prerequisites)
    ]
    deduped = list(dict.fromkeys(clean_prereqs))

    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        all_courses = {c.course_id: c for c in repo.list_courses() if c.course_id}
        if clean_course_id not in all_courses or any(p not in all_courses for p in deduped):
            raise CatalogError(404, "not_found", "Course not found.")
        publishable = _publishable_course_ids(actor)
        accessible = _accessible_course_ids(actor)
        if clean_course_id not in publishable or not (set(deduped) <= accessible):
            raise CatalogError(404, "not_found", "Course not found.")


        links = {
            cid: (deduped if cid == clean_course_id else list(rec.data.prerequisites))
            for cid, rec in all_courses.items()
        }
        if has_loop(links):
            raise CatalogError(409, "conflict", "Prerequisite cycle detected.")

        raw_data = to_json(all_courses[clean_course_id].data)
        raw_data["prerequisites"] = deduped
        updated = repo.update_course(clean_course_id, raw_data)
        if updated is None:
            raise CatalogError(404, "not_found", "Course not found.")
        audit(actor.user_id, "catalog.prerequisites_set", clean_course_id)
        valid_majors = _valid_major_ids(repo)
    return _serialize_course(updated, valid_majors, None)  # echo of the submitted list


def _build_study_map(
    repo: RecordRepository, major: TypedRecord[MajorData], actor: CatalogContext
) -> dict[str, Any]:
    valid_majors = _valid_major_ids(repo)
    # Same visibility as list_visible_courses: mine, or open for enrollment.
    visible_ids = _visible_course_ids(repo, actor)
    major_courses = [
        c
        for c in repo.list_courses(major_id=major.id)
        if c.course_id
        and c.course_id in visible_ids
        and isinstance(c.data.extra.get("term"), str)
        and c.data.extra.get("term")
    ]
    major_courses.sort(
        key=lambda c: (
            c.data.extra.get("order", 0) if isinstance(c.data.extra.get("order"), int) else 0,
            c.created_at,
            c.id,
        )
    )
    grouped: dict[str, list[dict[str, Any]]] = {}
    course_terms = _course_terms([c.course_id for c in major_courses if c.course_id])
    for c in major_courses:
        term_label = c.data.extra["term"]
        grouped.setdefault(term_label, []).append(
            _serialize_course(c, valid_majors, visible_ids, course_terms)
        )
    return {
        "major": _serialize_major(major),
        "terms": [{"label": label, "courses": items} for label, items in grouped.items()],
    }


def get_study_map(
    ctx: CatalogContext | Mapping[str, Any], major_id: Any
) -> dict[str, Any]:
    actor = _as_context(ctx)
    clean_major_id = _clean_string(major_id, "major_id", min_len=1, max_len=160)
    repo = RecordRepository()
    major = repo.get_major(clean_major_id)
    if major is None:
        raise CatalogError(404, "not_found", "Major not found.")
    return _build_study_map(repo, major, actor)


def _import_study_map_impl(
    ctx: CatalogContext | Mapping[str, Any],
    major_id: Any,
    terms: Any,
    *,
    audit: AuditCallback = noop_audit,
) -> tuple[dict[str, Any], int, int]:
    actor = _as_context(ctx)
    _require_publisher(actor)
    clean_major_id = _clean_string(major_id, "major_id", min_len=1, max_len=160)
    clean_terms = _clean_study_map_terms(terms)

    repo = RecordRepository()
    with transaction.atomic():
        repo.lock_catalog()
        major = repo.get_major(clean_major_id)
        if major is None:
            raise CatalogError(404, "not_found", "Major not found.")

        all_courses = [c for c in repo.list_courses() if c.course_id]
        all_existing_ids = {c.course_id for c in all_courses if c.course_id}
        major_courses = [c for c in all_courses if c.data.majorId == clean_major_id]
        existing_by_id = {c.course_id: c for c in major_courses if c.course_id}
        id_by_code = {
            c.data.code.strip().upper(): c.course_id
            for c in major_courses
            if c.course_id and c.data.code
        }

        listed = [course for term in clean_terms for course in term["courses"]]
        created_ids: set[str] = set()
        for course in listed:
            upper = course["code"].upper()
            if upper not in id_by_code:
                new_id = f"C{secrets.token_hex(4).upper()}"
                while new_id in all_existing_ids or new_id in created_ids:
                    new_id = f"C{secrets.token_hex(4).upper()}"
                id_by_code[upper] = new_id
                created_ids.add(new_id)

        # Build whole-graph prerequisite links BEFORE writing anything (CEO ruling 6).
        whole_links: dict[str, list[str]] = {
            c.course_id: list(c.data.prerequisites) for c in all_courses if c.course_id
        }
        planned_updates: list[tuple[str, dict[str, Any]]] = []
        order = 0
        for term in clean_terms:
            for course in term["courses"]:
                cid = id_by_code[course["code"].upper()]
                prereqs = list(
                    dict.fromkeys(
                        id_by_code[req.upper()]
                        for req in course["requires"]
                        if req.upper() in id_by_code
                    )
                )
                external_prereqs = [
                    req for req in course["requires"] if req.upper() not in id_by_code
                ]
                whole_links[cid] = prereqs
                planned_updates.append(
                    (
                        cid,
                        {
                            "code": course["code"],
                            "title": {"ar": course["title"], "en": course["title"]},
                            "term": term["label"],
                            "order": order,
                            "prerequisites": prereqs,
                            "externalPrerequisites": external_prereqs,
                        },
                    )
                )
                order += 1

        included_ids = {cid for cid, _ in planned_updates}
        omitted_to_clear = [
            existing
            for existing in major_courses
            if existing.course_id
            and existing.course_id not in included_ids
            and ("term" in existing.data.extra or "order" in existing.data.extra)
        ]

        # Modifying any existing course (overwrite or omission cleanup) requires can_publish on it,
        # and referencing existing prerequisites requires access — checked BEFORE cycle check/writes.
        modified_existing_ids = (included_ids - created_ids) | {
            e.course_id for e in omitted_to_clear if e.course_id
        }
        referenced_existing_prereqs = {
            pid
            for _cid, fields in planned_updates
            for pid in fields["prerequisites"]
            if pid not in created_ids
        }
        publishable = _publishable_course_ids(actor)
        accessible = _accessible_course_ids(actor)
        if not (modified_existing_ids <= publishable) or not (
            referenced_existing_prereqs <= accessible
        ):
            raise CatalogError(404, "not_found", "Course not found.")

        if has_loop(whole_links):
            raise CatalogError(409, "conflict", "Study map prerequisite cycle detected.")

        for cid, fields in planned_updates:
            if cid in created_ids:
                repo.create_course(
                    cid,
                    {
                        **fields,
                        "majorId": clean_major_id,
                        "openEnrollment": True,
                    },
                )
                _link_new_course(cid)
                _grant_creator_access(actor.user_id, cid)
            else:
                raw_data = to_json(existing_by_id[cid].data)
                raw_data.update(fields)
                repo.update_course(cid, raw_data)

        # Ruling 6: clear term and order on courses of this major omitted from new terms.
        for existing in omitted_to_clear:
            raw_data = to_json(existing.data)
            raw_data.pop("term", None)
            raw_data.pop("order", None)
            repo.update_course(existing.course_id, raw_data)


        audit(actor.user_id, "catalog.study_map_imported", clean_major_id)
        study_map = _build_study_map(repo, major, actor)
    return study_map, len(listed), len(created_ids)


def import_study_map(
    ctx: CatalogContext | Mapping[str, Any],
    major_id: Any,
    terms: Any,
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    """Import or replace a major's term study map (PUT /catalog/majors/{majorId}/study-map)."""
    study_map, _, _ = _import_study_map_impl(ctx, major_id, terms, audit=audit)
    return study_map


def _pick_id_field(
    obj: Mapping[str, Any], snake: str, camel: str, *, required: bool = True
) -> Any:
    if snake in obj and camel in obj:
        raise _validation_error(camel, "unknown_field", f"Provide {snake}, not both.")
    if snake in obj:
        return obj[snake]
    if camel in obj:
        return obj[camel]
    if required:
        raise _validation_error(snake, "required", f"{snake} is required.")
    return None


def catalog_action(
    ctx: CatalogContext | Mapping[str, Any],
    raw: Any,
    *,
    audit: AuditCallback = noop_audit,
) -> dict[str, Any]:
    """Action dispatcher ported from catalog.ts `catalogAction` (v1 actions only)."""
    if not isinstance(raw, Mapping) or "action" not in raw:
        raise _validation_error("action", "required", "action is required.")
    action = raw.get("action")
    if action == "create-faculty":
        obj = _check_exact_keys(raw, {"action", "name"})
        return create_faculty(ctx, obj["name"], audit=audit)
    if action == "create-major":
        obj = _check_exact_keys(raw, {"action", "name"}, {"faculty_id", "facultyId"})
        fid = _pick_id_field(obj, "faculty_id", "facultyId")
        return create_major(ctx, fid, obj["name"], audit=audit)
    if action == "create-course":
        obj = _check_exact_keys(raw, {"action", "title"}, {"major_id", "majorId", "code"})
        mid = _pick_id_field(obj, "major_id", "majorId")
        return create_course(ctx, mid, obj["title"], obj.get("code"), audit=audit)
    if action == "assign-course":
        obj = _check_exact_keys(
            raw, {"action"}, {"course_id", "courseId", "major_id", "majorId"}
        )
        cid = _pick_id_field(obj, "course_id", "courseId")
        mid = _pick_id_field(obj, "major_id", "majorId")
        return assign_course_major(ctx, cid, mid, audit=audit)
    if action == "import-study-map":
        obj = _check_exact_keys(raw, {"action", "terms"}, {"major_id", "majorId"})
        mid = _pick_id_field(obj, "major_id", "majorId")
        study_map, total, created = _import_study_map_impl(
            ctx, mid, obj["terms"], audit=audit
        )
        return {
            **study_map,
            "id": study_map["major"]["id"],
            "courses": total,
            "created": created,
        }
    if action == "set-prerequisites":
        obj = _check_exact_keys(
            raw, {"action", "prerequisites"}, {"course_id", "courseId"}
        )
        cid = _pick_id_field(obj, "course_id", "courseId")
        return set_course_prerequisites(ctx, cid, obj["prerequisites"], audit=audit)

    raise _validation_error("action", "invalid_choice", f"Unsupported catalog action: {action!r}.")


def union_tree(
    ctx: CatalogContext | Mapping[str, Any], scope: str
) -> dict[str, Any]:
    """Overlay published trees across a major or the whole university (catalog.ts:639-766)."""
    actor = _as_context(ctx)
    if scope not in ("major", "university"):
        raise _validation_error("scope", "invalid_choice", "scope must be 'major' or 'university'.")

    all_cat = catalog(actor)
    here = next((c for c in all_cat["courses"] if c["id"] == actor.course_id), None)
    if scope == "university":
        courses = list(all_cat["courses"])
        layout_key = "tree_layout:university"
    else:
        if here and here["major_id"]:
            courses = [c for c in all_cat["courses"] if c["major_id"] == here["major_id"]]
            layout_key = f"tree_layout:{here['major_id']}"
        else:
            courses = [c for c in all_cat["courses"] if c["id"] == actor.course_id]
            layout_key = f"tree_layout:course:{actor.course_id or ''}"

    repo = RecordRepository()
    course_ids = sorted(c["id"] for c in courses)
    releases = []
    for cid in course_ids:
        rel = repo.latest_graph_release(cid)
        if rel is not None:
            releases.append((cid, rel.data.graph))

    concepts: dict[str, dict[str, Any]] = {}
    edges: dict[str, dict[str, Any]] = {}
    for cid, graph in releases:
        for c in graph.concepts:
            node = concepts.get(c.id)
            if node is None:
                node = {
                    "id": c.id,
                    "label": {"ar": c.label.ar, "en": c.label.en},
                    "scope": "foundation",
                    "courses": [],
                    "mentionedIn": [],
                }
            if c.scope == "foundation":
                node["mentionedIn"].append(cid)
            else:
                node["courses"].append(cid)
                node["scope"] = "course"
            concepts[c.id] = node

        for e in graph.edges:
            edge_id = f"{e.from_}|{e.to}"
            edge = edges.get(edge_id)
            if edge is None:
                edge = {**to_json(e), "courses": []}
            edge["courses"].append(cid)
            if e.type == "prerequisite":
                edge["type"] = "prerequisite"
            edges[edge_id] = edge

    materials: dict[str, dict[str, Any]] = {}
    by_evidence: dict[str, str] = {}
    if course_ids:
        versions = list(
            RefMaterialVersion.objects.filter(
                course_id__in=course_ids,
                current_version=True,
                role__in=["instructor", "umbrella"],
            ).order_by("course_id", "title", "id")
        )
        version_ids = [v.id for v in versions]
        chunks_by_version: dict[str, list[str]] = defaultdict(list)
        if version_ids:
            for chunk in RefEvidenceChunk.objects.filter(
                version_id__in=version_ids,
                status="approved",
            ).order_by("page", "id"):
                chunks_by_version[chunk.version_id].append(chunk.id)

        for v in versions:
            metadata = v.metadata if isinstance(v.metadata, dict) else {}
            doc_hash = metadata.get("documentHash")
            orig_filename = metadata.get("originalFilename")
            key_part = doc_hash if isinstance(doc_hash, str) and doc_hash else v.source_key
            mat_id = f"{v.course_id}:{v.role}:{key_part}"
            if isinstance(orig_filename, str) and orig_filename:
                display_title = _PDF_SUFFIX_RE.sub("", orig_filename) or v.title
            else:
                display_title = v.title
            material = materials.get(mat_id)
            if material is None:
                material = {
                    "id": mat_id,
                    "courseId": v.course_id,
                    "title": display_title,
                    "role": v.role,
                    "versionIds": [],
                    "conceptIds": [],
                }
                materials[mat_id] = material
            if v.id not in material["versionIds"]:
                material["versionIds"].append(v.id)
            for ev_id in chunks_by_version.get(v.id, ()):
                by_evidence[ev_id] = mat_id

    for _cid, graph in releases:
        for c in graph.concepts:
            for ev_id in c.evidenceIds:
                mat_id = by_evidence.get(ev_id)
                if mat_id and mat_id in materials:
                    if c.id not in materials[mat_id]["conceptIds"]:
                        materials[mat_id]["conceptIds"].append(c.id)

    raw_layout = repo.get_tree_layout(layout_key)
    positions = raw_layout.get("positions") if isinstance(raw_layout, Mapping) else None
    layout = dict(positions) if isinstance(positions, Mapping) else {}

    major_names = {m["id"]: m["name"] for m in all_cat["majors"]}
    used_major_ids = {c["major_id"] for c in courses if c["major_id"]}
    return {
        "scope": scope,
        "current": actor.course_id,
        "layoutKey": layout_key,
        "courses": [
            {**c, "major": major_names.get(c["major_id"])}
            for c in courses
        ],
        "concepts": list(concepts.values()),
        "edges": list(edges.values()),
        "majors": [m for m in all_cat["majors"] if m["id"] in used_major_ids],
        "materials": list(materials.values()),
        "layout": layout,
    }


catalogAction = catalog_action
unionTree = union_tree
