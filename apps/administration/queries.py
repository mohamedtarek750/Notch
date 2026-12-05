"""Admin Portal reads. Every figure is computed from the live tables; nothing is sampled or invented.

A metric the data cannot support is returned as None (shown as "not available"), never as 0.
Personal learning content (attempt answers, tutor questions, advisor notes) is never read here:
learning figures are institution-wide counts only.
"""

import csv
import io
from collections import Counter, defaultdict
from datetime import datetime, time, timedelta
from typing import Any

from django.db.models import Count, Q
from django.db.models.functions import TruncDate, TruncMonth
from django.utils import timezone

from apps.accounts.models import Account, AuditEvent, ConsentRecord, Learner
from apps.courses import academic, curriculum
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

from . import terms as term_links
from .models import AcademicProfile, AcademicTerm, CourseTerm
from .services import default_settings, invalid, not_found

ROLES = ("student", "instructor", "advisor")
SORTS = {"name", "email", "institution_id", "status", "courses", "academic_year", "students"}


def iso(value):
    return value.isoformat().replace("+00:00", "Z") if value else None


def paginate(items: list, params) -> dict[str, Any]:
    try:
        page = max(1, int(params.get("page", 1)))
        size = min(200, max(1, int(params.get("page_size", 25))))
    except (TypeError, ValueError):
        raise invalid("page", "invalid") from None
    total = len(items)
    start = (page - 1) * size
    return {"items": items[start:start + size], "total": total, "page": page, "page_size": size}


# ---------------------------------------------------------------- catalog lookups


def catalog_maps() -> dict[str, Any]:
    repo = RecordRepository()
    faculties = {f.id: f for f in repo.list_faculties()}
    majors = {m.id: m for m in repo.list_majors()}
    courses = {c.course_id: c for c in repo.list_courses() if c.course_id}
    return {"faculties": faculties, "majors": majors, "courses": courses, "terms": term_links.course_terms()}


def _term_matches(term: dict | None, params) -> bool:
    """Academic-term filters shared by the lists: term_id, or year and/or semester."""
    if params.get("term_id") and (term or {}).get("id") != params["term_id"]:
        return False
    if params.get("year") and str((term or {}).get("year") or "") != str(params["year"]):
        return False
    if params.get("semester") and (term or {}).get("semester") != params["semester"]:
        return False
    return True


def _term_filtered(params) -> bool:
    return any(params.get(k) for k in ("term_id", "year", "semester"))


def bilingual(value) -> dict[str, str]:
    return {"en": value.en, "ar": value.ar}


def course_brief(course) -> dict[str, Any]:
    return {"id": course.course_id, "code": course.data.code or course.course_id, "title": bilingual(course.data.title)}


# ---------------------------------------------------------------- people


def _people_rows(role: str) -> list[dict[str, Any]]:
    members = {m.user_id: m for m in RefMembership.objects.filter(role=role)}
    ids = list(members)
    users = {u.id: u for u in RefUser.objects.filter(id__in=ids)}
    accounts = {a.ref_user_id: a for a in Account.objects.filter(ref_user_id__in=ids)}
    profiles = {p.account_id: p for p in AcademicProfile.objects.filter(account__in=accounts.values())}
    access = defaultdict(list)
    for row in RefCourseAccess.objects.filter(user_id__in=ids, access_role=role):
        access[row.user_id].append(row)
    advising = defaultdict(list)
    if role == "student":
        for row in RefAdvisorAssignment.objects.filter(student_id__in=ids, active=True):
            advising[row.student_id].append(row.advisor_id)
    elif role == "advisor":
        for row in RefAdvisorAssignment.objects.filter(advisor_id__in=ids, active=True):
            advising[row.advisor_id].append(row.student_id)
    maps = catalog_maps()
    teaching_students = Counter()
    if role == "instructor":
        taught = {r.course_id for rows in access.values() for r in rows if r.active}
        for course_id, n in RefCourseAccess.objects.filter(course_id__in=taught, access_role="student", active=True).values_list(
                "course_id").annotate(n=Count("user_id")):
            teaching_students[course_id] = n
    rows = []
    for ref_id, member in members.items():
        user, account = users.get(ref_id), accounts.get(ref_id)
        profile = profiles.get(account.pk) if account else None
        name_en = (account.display_name_en if account and account.display_name_en else None) or (user.name.get("en") if user else "") or ref_id
        name_ar = (account.display_name_ar if account and account.display_name_ar else None) or (user.name.get("ar") if user else "") or name_en
        if account is None:
            status = "no_account"
        else:
            status = "active" if account.is_active and member.active else "inactive"
        active_courses = sorted(r.course_id for r in access[ref_id] if r.active)
        faculty_id = profile.faculty_id if profile else ""
        major_id = profile.major_id if profile else ""
        row = {
            "id": ref_id,
            "account_id": str(account.pk) if account else None,
            "role": role,
            "name": {"en": name_en, "ar": name_ar},
            "email": account.university_email if account else None,
            "institution_id": (profile.institution_id if profile and profile.institution_id else None) or (user.external_id if user else None),
            "faculty": _entity(maps["faculties"].get(faculty_id)),
            "major": _entity(maps["majors"].get(major_id)),
            "academic_year": profile.academic_year if profile else None,
            "status": status,
            "last_login": iso(account.last_login) if account else None,
            "courses": [course_brief(maps["courses"][c]) for c in active_courses if c in maps["courses"]],
        }
        if role == "student":
            row["advisor_ids"] = sorted(advising[ref_id])
        if role == "advisor":
            row["student_count"] = len(advising[ref_id])
        if role == "instructor":
            row["student_count"] = sum(teaching_students[c] for c in active_courses)
        rows.append(row)
    if role == "student":
        advisor_names = _names(sorted({a for r in rows for a in r["advisor_ids"]}))
        for row in rows:
            row["advisors"] = [{"id": a, "name": advisor_names.get(a, {"en": a, "ar": a})} for a in row.pop("advisor_ids")]
    return rows


def _entity(record) -> dict[str, Any] | None:
    if record is None:
        return None
    return {"id": record.id, "name": bilingual(record.data.name)}


def _names(ref_ids: list[str]) -> dict[str, dict[str, str]]:
    accounts = {a.ref_user_id: a for a in Account.objects.filter(ref_user_id__in=ref_ids)}
    out = {}
    for user in RefUser.objects.filter(id__in=ref_ids):
        account = accounts.get(user.id)
        en = (account.display_name_en if account else "") or user.name.get("en") or user.id
        ar = (account.display_name_ar if account else "") or user.name.get("ar") or en
        out[user.id] = {"en": en, "ar": ar}
    return out


def list_people(role: str, params) -> dict[str, Any]:
    rows = _people_rows(role)
    if _term_filtered(params):
        terms = term_links.course_terms()
        rows = [r for r in rows if any(_term_matches(terms.get(c["id"]), params) for c in r["courses"])]
    q = (params.get("q") or "").strip().casefold()
    if q:
        rows = [r for r in rows if q in r["name"]["en"].casefold() or q in r["name"]["ar"].casefold()
                or q in (r["email"] or "") or q in (r["institution_id"] or "").casefold() or q in r["id"].casefold()]
    filters = {
        "status": lambda r, v: r["status"] == v,
        "faculty_id": lambda r, v: (r["faculty"] or {}).get("id") == v,
        "major_id": lambda r, v: (r["major"] or {}).get("id") == v,
        "academic_year": lambda r, v: str(r["academic_year"] or "") == v,
        "course_id": lambda r, v: any(c["id"] == v for c in r["courses"]),
        "advisor_id": lambda r, v: (v == "none" and not r.get("advisors")) or any(a["id"] == v for a in r.get("advisors", [])),
    }
    for key, test in filters.items():
        value = params.get(key)
        if value:
            rows = [r for r in rows if test(r, value)]
    sort = params.get("sort") or "name"
    if sort not in SORTS:
        raise invalid("sort", "invalid")
    language = "ar" if params.get("lang") == "ar" else "en"
    keys = {
        "name": lambda r: r["name"][language].casefold(),
        "email": lambda r: r["email"] or "",
        "institution_id": lambda r: r["institution_id"] or "",
        "status": lambda r: r["status"],
        "courses": lambda r: len(r["courses"]),
        "academic_year": lambda r: r["academic_year"] or 0,
        "students": lambda r: r.get("student_count", 0),
    }
    rows.sort(key=keys[sort], reverse=params.get("dir") == "desc")
    return paginate(rows, params)


def person_detail(role: str, ref_id: str) -> dict[str, Any]:
    rows = [r for r in _people_rows(role) if r["id"] == ref_id]
    if not rows:
        raise not_found()
    person = rows[0]
    maps = catalog_maps()
    access = RefCourseAccess.objects.filter(user_id=ref_id, access_role=role).order_by("course_id")
    counts = dict(RefCourseAccess.objects.filter(course_id__in=[a.course_id for a in access], access_role="student", active=True)
                  .values_list("course_id").annotate(n=Count("user_id")))
    person["enrollments"] = [{
        **(course_brief(maps["courses"][a.course_id]) if a.course_id in maps["courses"] else {"id": a.course_id, "code": a.course_id, "title": {"en": a.course_id, "ar": a.course_id}}),
        "active": a.active, "can_review": a.can_review, "can_publish": a.can_publish,
        "term": maps["terms"].get(a.course_id),
        "credit_hours": maps["courses"][a.course_id].data.extra.get("creditHours") if a.course_id in maps["courses"] else None,
        "student_count": counts.get(a.course_id, 0),
    } for a in access]
    account = Account.objects.filter(ref_user_id=ref_id).first()
    if role == "advisor":
        assigned = list(RefAdvisorAssignment.objects.filter(advisor_id=ref_id, active=True).values_list("student_id", flat=True))
        students = [r for r in _people_rows("student") if r["id"] in assigned]
        person["students"] = students
        person["year_distribution"] = dict(Counter(str(s["academic_year"] or "unknown") for s in students))
    if role == "student":
        history = RefAdvisorAssignment.objects.filter(student_id=ref_id).order_by("advisor_id")
        names = _names([h.advisor_id for h in history])
        person["advisor_history"] = [{"id": h.advisor_id, "name": names.get(h.advisor_id), "active": h.active} for h in history]
        person["academic"] = _academic(account)
        person["learners"] = [{"course_id": row.course_id, "status": row.status}
                              for row in Learner.objects.filter(account=account)] if account else []
        consent = {}
        if account:
            for course_id, status in ConsentRecord.objects.filter(learner__account=account).values_list("course_id", "status"):
                if status == "active" or course_id not in consent:
                    consent[course_id] = status
        for enrollment in person["enrollments"]:
            enrollment["consent"] = consent.get(enrollment["id"], "none")
    person["activity"] = activity_for("account", str(account.pk)) if account else []
    return person


def _academic(account) -> dict[str, Any]:
    if account is None or not account.is_active:
        return {"current": None, "assignments": [], "academic_records": [], "available": False}
    try:
        history = academic.student_history(account.ref_user_id)
    except Exception:  # an inactive membership: the curriculum service treats the student as unknown
        return {"current": None, "assignments": [], "academic_records": [], "available": False}
    return {**history, "available": True}


# ---------------------------------------------------------------- courses


def _course_counts() -> tuple[Counter, dict[str, list[str]]]:
    students = Counter(dict(RefCourseAccess.objects.filter(access_role="student", active=True)
                            .values_list("course_id").annotate(n=Count("user_id"))))
    instructors = defaultdict(list)
    for row in RefCourseAccess.objects.filter(access_role="instructor", active=True):
        instructors[row.course_id].append(row.user_id)
    return students, instructors


def course_row(course, maps, students, instructors, names) -> dict[str, Any]:
    major = maps["majors"].get(course.data.majorId or "")
    faculty = maps["faculties"].get(major.data.facultyId) if major else None
    extra = course.data.extra
    description = extra.get("description") if isinstance(extra.get("description"), dict) else None
    return {
        **course_brief(course),
        "description": description,
        "major": _entity(major),
        "faculty": _entity(faculty),
        "credit_hours": extra.get("creditHours"),
        "level": extra.get("level"),
        "term": maps["terms"].get(course.course_id),
        "status": extra.get("status") or "active",
        "open_enrollment": bool(course.data.openEnrollment),
        "prerequisites": [course_brief(maps["courses"][p]) for p in course.data.prerequisites if p in maps["courses"]],
        "student_count": students.get(course.course_id, 0),
        "instructors": [{"id": i, "name": names.get(i, {"en": i, "ar": i})} for i in sorted(instructors.get(course.course_id, []))],
    }


def list_courses(params) -> dict[str, Any]:
    maps = catalog_maps()
    students, instructors = _course_counts()
    names = _names(sorted({i for ids in instructors.values() for i in ids}))
    rows = [course_row(c, maps, students, instructors, names) for c in maps["courses"].values()]
    q = (params.get("q") or "").strip().casefold()
    if q:
        rows = [r for r in rows if q in r["code"].casefold() or q in r["title"]["en"].casefold() or q in r["title"]["ar"].casefold()]
    tests = {
        "major_id": lambda r, v: (r["major"] or {}).get("id") == v,
        "faculty_id": lambda r, v: (r["faculty"] or {}).get("id") == v,
        "status": lambda r, v: r["status"] == v,
        "instructor": lambda r, v: (v == "none" and not r["instructors"]) or any(i["id"] == v for i in r["instructors"]),
    }
    for key, test in tests.items():
        value = params.get(key)
        if value:
            rows = [r for r in rows if test(r, value)]
    if _term_filtered(params):
        rows = [r for r in rows if _term_matches(r["term"], params)]
    sort = params.get("sort") or "code"
    keys = {"code": lambda r: r["code"], "title": lambda r: r["title"]["en"].casefold(), "students": lambda r: r["student_count"],
            "term": lambda r: (r["term"] or {}).get("year", 0) * 10 + ("spring", "summer", "fall").index((r["term"] or {}).get("semester", "spring")),
            "credit_hours": lambda r: r["credit_hours"] or 0, "status": lambda r: r["status"]}
    if sort not in keys:
        raise invalid("sort", "invalid")
    rows.sort(key=keys[sort], reverse=params.get("dir") == "desc")
    return paginate(rows, params)


def course_detail(course_id: str) -> dict[str, Any]:
    maps = catalog_maps()
    course = maps["courses"].get(course_id)
    if course is None:
        raise not_found("Course not found.")
    students, instructors = _course_counts()
    names = _names(instructors.get(course_id, []))
    row = course_row(course, maps, students, instructors, names)
    access = list(RefCourseAccess.objects.filter(course_id=course_id).exclude(access_role="advisor"))
    people = {r["id"]: r for role in ("student", "instructor") for r in _people_rows(role)
              if r["id"] in {a.user_id for a in access}}
    row["roster"] = [{
        "id": a.user_id, "role": a.access_role, "active": a.active, "can_review": a.can_review, "can_publish": a.can_publish,
        "name": people.get(a.user_id, {}).get("name", {"en": a.user_id, "ar": a.user_id}),
        "email": people.get(a.user_id, {}).get("email"),
        "institution_id": people.get(a.user_id, {}).get("institution_id"),
        "status": people.get(a.user_id, {}).get("status", "no_account"),
    } for a in sorted(access, key=lambda a: (a.access_role, a.user_id))]
    row["activity"] = activity_for("course", course_id)
    return row


def catalog_tree() -> dict[str, Any]:
    maps = catalog_maps()
    profiles = AcademicProfile.objects.filter(account__is_active=True)
    roles = dict(RefMembership.objects.values_list("user_id", "role"))
    per_major = defaultdict(Counter)
    per_faculty = defaultdict(Counter)
    for profile in profiles.select_related("account"):
        role = roles.get(profile.account.ref_user_id)
        if profile.major_id:
            per_major[profile.major_id][role] += 1
        if profile.faculty_id:
            per_faculty[profile.faculty_id][role] += 1
    courses_per_major = Counter(c.data.majorId for c in maps["courses"].values() if c.data.majorId)
    faculties = []
    for faculty in maps["faculties"].values():
        majors = [{
            "id": m.id, "name": bilingual(m.data.name), "faculty_id": m.data.facultyId,
            "status": m.data.extra.get("status") or "active",
            "students": per_major[m.id]["student"], "instructors": per_major[m.id]["instructor"],
            "courses": courses_per_major[m.id],
        } for m in maps["majors"].values() if m.data.facultyId == faculty.id]
        faculties.append({
            "id": faculty.id, "name": bilingual(faculty.data.name), "status": faculty.data.extra.get("status") or "active",
            "students": per_faculty[faculty.id]["student"], "instructors": per_faculty[faculty.id]["instructor"],
            "advisors": per_faculty[faculty.id]["advisor"], "courses": sum(m["courses"] for m in majors), "majors": majors,
        })
    orphan_majors = [{"id": m.id, "name": bilingual(m.data.name), "faculty_id": m.data.facultyId}
                     for m in maps["majors"].values() if m.data.facultyId not in maps["faculties"]]
    unplaced_courses = [course_brief(c) for c in maps["courses"].values() if not c.data.majorId or c.data.majorId not in maps["majors"]]
    return {"faculties": faculties, "orphan_majors": orphan_majors, "unplaced_courses": unplaced_courses}


# ---------------------------------------------------------------- relationships


def list_enrollments(role: str, params) -> dict[str, Any]:
    """course_access rows of one role (student enrollments or instructor teaching)."""
    maps = catalog_maps()
    rows = RefCourseAccess.objects.filter(access_role=role)
    if params.get("course_id"):
        rows = rows.filter(course_id=params["course_id"])
    if params.get("user_id"):
        rows = rows.filter(user_id=params["user_id"])
    if params.get("active") in ("true", "false"):
        rows = rows.filter(active=params["active"] == "true")
    rows = list(rows)
    names = _names(sorted({r.user_id for r in rows}))
    emails = dict(Account.objects.filter(ref_user_id__in=names).values_list("ref_user_id", "university_email"))
    out = []
    for r in rows:
        course = maps["courses"].get(r.course_id)
        major = maps["majors"].get(course.data.majorId or "") if course else None
        out.append({
            "user_id": r.user_id, "name": names.get(r.user_id, {"en": r.user_id, "ar": r.user_id}), "email": emails.get(r.user_id),
            "course": course_brief(course) if course else {"id": r.course_id, "code": r.course_id, "title": {"en": r.course_id, "ar": r.course_id}},
            "major": _entity(major), "term": maps["terms"].get(r.course_id),
            "active": r.active, "can_review": r.can_review, "can_publish": r.can_publish,
        })
    if params.get("major_id"):
        out = [r for r in out if (r["major"] or {}).get("id") == params["major_id"]]
    if _term_filtered(params):
        out = [r for r in out if _term_matches(r["term"], params)]
    q = (params.get("q") or "").strip().casefold()
    if q:
        out = [r for r in out if q in r["name"]["en"].casefold() or q in r["name"]["ar"].casefold() or q in (r["email"] or "")
               or q in r["course"]["code"].casefold() or q in r["course"]["title"]["en"].casefold()]
    out.sort(key=lambda r: (not r["active"], r["course"]["code"], r["name"]["en"].casefold()))
    return paginate(out, params)


def list_advising(params) -> dict[str, Any]:
    students = _people_rows("student")
    advisors = {a["id"]: a for a in _people_rows("advisor")}
    if params.get("advisor_id"):
        target = params["advisor_id"]
        assigned = set(RefAdvisorAssignment.objects.filter(advisor_id=target, active=True).values_list("student_id", flat=True))
        students = [s for s in students if s["id"] in assigned]
    view = params.get("view")
    if view == "unassigned":
        students = [s for s in students if not s["advisors"]]
    elif view == "assigned":
        students = [s for s in students if s["advisors"]]
    for key, test in {
        "faculty_id": lambda r, v: (r["faculty"] or {}).get("id") == v,
        "major_id": lambda r, v: (r["major"] or {}).get("id") == v,
        "academic_year": lambda r, v: str(r["academic_year"] or "") == v,
    }.items():
        if params.get(key):
            students = [s for s in students if test(s, params[key])]
    q = (params.get("q") or "").strip().casefold()
    if q:
        students = [s for s in students if q in s["name"]["en"].casefold() or q in (s["email"] or "") or q in (s["institution_id"] or "").casefold()]
    students.sort(key=lambda s: s["name"]["en"].casefold())
    page = paginate(students, params)
    page["caseloads"] = sorted(
        [{"id": a["id"], "name": a["name"], "student_count": a["student_count"], "status": a["status"]} for a in advisors.values()],
        key=lambda a: -a["student_count"],
    )
    return page


# ---------------------------------------------------------------- activity


def _event(row: AuditEvent, actors: dict) -> dict[str, Any]:
    actor = actors.get(row.actor_id)
    return {
        "id": str(row.id), "action": row.action, "entity": row.entity, "entity_id": row.entity_id,
        "occurred_at": iso(row.occurred_at),
        "actor": {"id": str(actor.pk), "email": actor.university_email,
                  "name": {"en": actor.display_name_en or actor.university_email, "ar": actor.display_name_ar or actor.display_name_en or actor.university_email}}
        if actor else None,
    }


def _serialize_events(rows) -> list[dict[str, Any]]:
    rows = list(rows)
    actors = {a.pk: a for a in Account.objects.filter(pk__in={r.actor_id for r in rows if r.actor_id})}
    return [_event(r, actors) for r in rows]


def activity_for(entity: str, entity_id: str, limit: int = 30) -> list[dict[str, Any]]:
    from .services import audit_id

    return _serialize_events(AuditEvent.objects.filter(entity=entity, entity_id=audit_id(entity_id)).order_by("-occurred_at")[:limit])


def _day(value: str | None, field: str, end: bool = False):
    if not value:
        return None
    try:
        day = datetime.fromisoformat(value).date()
    except ValueError:
        raise invalid(field, "invalid") from None
    moment = datetime.combine(day + timedelta(days=1) if end else day, time.min)
    return timezone.make_aware(moment, timezone.get_current_timezone())


def list_activity(params) -> dict[str, Any]:
    rows = AuditEvent.objects.all()
    if params.get("actor"):
        rows = rows.filter(Q(actor__university_email__icontains=params["actor"]) | Q(actor__display_name_en__icontains=params["actor"]))
    if params.get("action"):
        rows = rows.filter(action__startswith=params["action"])
    if params.get("entity"):
        rows = rows.filter(entity=params["entity"])
    if params.get("entity_id"):
        rows = rows.filter(entity_id=params["entity_id"])
    start, end = _day(params.get("from"), "from"), _day(params.get("to"), "to", end=True)
    if start:
        rows = rows.filter(occurred_at__gte=start)
    if end:
        rows = rows.filter(occurred_at__lt=end)
    try:
        page = max(1, int(params.get("page", 1)))
        size = min(200, max(1, int(params.get("page_size", 25))))
    except (TypeError, ValueError):
        raise invalid("page", "invalid") from None
    total = rows.count()
    items = _serialize_events(rows.order_by("-occurred_at", "-id")[(page - 1) * size: page * size])
    actions = sorted(set(AuditEvent.objects.values_list("action", flat=True).distinct()))
    entities = sorted(set(AuditEvent.objects.values_list("entity", flat=True).distinct()))
    return {"items": items, "total": total, "page": page, "page_size": size, "actions": actions, "entities": entities}


# ---------------------------------------------------------------- dashboard and reports


def _role_counts() -> dict[str, dict[str, int]]:
    members = dict(RefMembership.objects.values_list("user_id", "active"))
    roles = dict(RefMembership.objects.values_list("user_id", "role"))
    accounts = dict(Account.objects.filter(ref_user_id__in=members).values_list("ref_user_id", "is_active"))
    out = {role: {"total": 0, "active": 0, "inactive": 0, "no_account": 0} for role in ROLES}
    for user_id, role in roles.items():
        if role not in out:
            continue
        out[role]["total"] += 1
        if user_id not in accounts:
            out[role]["no_account"] += 1
        elif accounts[user_id] and members[user_id]:
            out[role]["active"] += 1
        else:
            out[role]["inactive"] += 1
    return out


def dashboard() -> dict[str, Any]:
    roles = _role_counts()
    maps = catalog_maps()
    students, instructors = _course_counts()
    active_students = set(RefMembership.objects.filter(role="student", active=True).values_list("user_id", flat=True))
    enrolled = set(RefCourseAccess.objects.filter(access_role="student", active=True).values_list("user_id", flat=True))
    advised = set(RefAdvisorAssignment.objects.filter(active=True).values_list("student_id", flat=True))
    courses = list(maps["courses"].values())
    active_courses = [c for c in courses if (c.data.extra.get("status") or "active") == "active"]
    without_instructor = [c for c in active_courses if not instructors.get(c.course_id)]
    inactive_with_relations = _inactive_with_relations()
    profiles = AcademicProfile.objects.filter(account__is_active=True)
    roles_by_ref = dict(RefMembership.objects.filter(role="student").values_list("user_id", "role"))
    by_major = Counter()
    for profile in profiles.select_related("account"):
        if profile.account.ref_user_id in roles_by_ref:
            by_major[profile.major_id or ""] += 1
    caseload = Counter(RefAdvisorAssignment.objects.filter(active=True).values_list("advisor_id", flat=True))
    advisor_names = _names(list(RefMembership.objects.filter(role="advisor").values_list("user_id", flat=True)))
    by_course = sorted(((maps["courses"][cid].data.code, n) for cid, n in students.items() if cid in maps["courses"]), key=lambda x: -x[1])
    courses_by_major = Counter(c.data.majorId or "" for c in courses)
    term = term_links.current_term()
    return {
        "kpis": {
            "students": roles["student"]["total"], "active_students": roles["student"]["active"],
            "instructors": roles["instructor"]["total"], "advisors": roles["advisor"]["total"],
            "courses": len(courses), "active_courses": len(active_courses),
            "enrollments": sum(students.values()),
            "unenrolled_students": len(active_students - enrolled),
            "courses_without_instructors": len(without_instructor),
            "students_without_advisors": len(active_students - advised),
        },
        "roles": roles,
        "students_by_major": [{"id": k or None, "name": bilingual(maps["majors"][k].data.name) if k in maps["majors"] else None, "count": v}
                              for k, v in by_major.most_common()],
        "courses_by_major": [{"id": k or None, "name": bilingual(maps["majors"][k].data.name) if k in maps["majors"] else None, "count": v}
                             for k, v in courses_by_major.most_common()],
        "enrollments_by_course": [{"code": code, "count": n} for code, n in by_course[:12]],
        "advisor_caseload": [{"id": a, "name": advisor_names.get(a, {"en": a, "ar": a}), "count": caseload.get(a, 0)}
                             for a in sorted(advisor_names, key=lambda a: -caseload.get(a, 0))],
        "account_creations": _creations(),
        "alerts": {
            "students_without_advisors": len(active_students - advised),
            "courses_without_instructors": [course_brief(c) for c in without_instructor[:10]],
            "inactive_with_relations": inactive_with_relations,
            "unenrolled_students": len(active_students - enrolled),
            "current_term": None if term else "missing",
            "courses_without_term": len([c for c in courses if c.course_id not in maps["terms"]]),
            "courses_without_major": len([c for c in courses if not c.data.majorId or c.data.majorId not in maps["majors"]]),
            "students_without_profile": len(active_students - set(
                AcademicProfile.objects.exclude(major_id="").values_list("account__ref_user_id", flat=True))),
        },
        "current_term": term_links.term_payload(term),
        "recent_activity": _serialize_events(AuditEvent.objects.exclude(actor__isnull=True).order_by("-occurred_at")[:8]),
    }


def _inactive_with_relations() -> int:
    inactive = set(Account.objects.filter(is_active=False).values_list("ref_user_id", flat=True))
    inactive |= set(RefMembership.objects.filter(active=False).values_list("user_id", flat=True))
    related = set(RefCourseAccess.objects.filter(active=True, user_id__in=inactive).values_list("user_id", flat=True))
    related |= set(RefAdvisorAssignment.objects.filter(active=True).filter(
        Q(advisor_id__in=inactive) | Q(student_id__in=inactive)).values_list("advisor_id", flat=True))
    return len(related & inactive) if related else 0


def _creations(months: int = 12) -> list[dict[str, Any]]:
    """Accounts created per month, from the append-only audit log (account.create); the only reliable timestamp."""
    since = timezone.now() - timedelta(days=31 * months)
    rows = (AuditEvent.objects.filter(action="account.create", occurred_at__gte=since)
            .annotate(month=TruncMonth("occurred_at")).values("month").annotate(n=Count("id")).order_by("month"))
    return [{"month": r["month"].strftime("%Y-%m"), "count": r["n"]} for r in rows]


def reports(params) -> dict[str, Any]:
    start = _day(params.get("from"), "from") or timezone.now() - timedelta(days=90)
    end = _day(params.get("to"), "to", end=True) or timezone.now()
    if end <= start:
        raise invalid("to", "before_from")
    course_id = params.get("course_id") or None
    maps = catalog_maps()
    selected = set(maps["courses"])
    if params.get("major_id"):
        selected = {c for c in selected if maps["courses"][c].data.majorId == params["major_id"]}
    if params.get("faculty_id"):
        majors = {m for m, rec in maps["majors"].items() if rec.data.facultyId == params["faculty_id"]}
        selected = {c for c in selected if maps["courses"][c].data.majorId in majors}
    if _term_filtered(params):
        selected = {c for c in selected if _term_matches(maps["terms"].get(c), params)}
    if course_id:
        selected &= {course_id}
    students, instructors = _course_counts()
    dash = dashboard()
    events = AuditEvent.objects.filter(occurred_at__gte=start, occurred_at__lt=end)
    trend = (events.filter(action="admin.enrollment_added", entity="course")
             .annotate(day=TruncDate("occurred_at")).values("day").annotate(n=Count("id")).order_by("day"))
    learning = InteractionEventCounts(selected, start, end)
    instructor_load = Counter()
    for cid in selected:
        for i in instructors.get(cid, []):
            instructor_load[i] += students.get(cid, 0)
    instructor_names = _names(list(instructor_load))
    terms = Counter((maps["terms"].get(c) or {}).get("id") for c in selected)
    term_by_id = {t["id"]: t for t in maps["terms"].values() if t}
    return {
        "range": {"from": iso(start), "to": iso(end)},
        "users": {"roles": dash["roles"], "account_creations": dash["account_creations"]},
        "academic": {
            "students_by_major": dash["students_by_major"],
            "enrollments_by_course": sorted([{"code": maps["courses"][c].data.code, "count": students.get(c, 0)} for c in selected],
                                            key=lambda r: -r["count"]),
            "courses_by_term": [{"term": term_by_id.get(k), "count": v} for k, v in terms.most_common()],
            "enrollment_trend": [{"day": r["day"].isoformat(), "count": r["n"]} for r in trend],
            "academic_records": _record_summary(),
        },
        "instructors": {
            "teaching_assignments": sum(len(instructors.get(c, [])) for c in selected),
            "courses_without_instructors": len([c for c in selected if not instructors.get(c)]),
            "students_per_instructor": [{"id": i, "name": instructor_names.get(i), "count": n} for i, n in instructor_load.most_common()],
        },
        "advisors": {
            "caseload": dash["advisor_caseload"],
            "assigned_students": dash["kpis"]["active_students"] - dash["kpis"]["students_without_advisors"],
            "unassigned_students": dash["kpis"]["students_without_advisors"],
        },
        "learning": learning,
    }


def _record_summary() -> dict[str, int]:
    from apps.courses.models import AcademicRecord

    latest = {}
    for row in AcademicRecord.objects.order_by("recorded_at", "id").values("account_id", "course_code", "status"):
        latest[(row["account_id"], row["course_code"])] = row["status"]
    return dict(Counter(latest.values()))


def InteractionEventCounts(course_ids: set[str], start, end) -> dict[str, Any]:  # noqa: N802 - reads as a section
    """Institution-wide learning counts for the selected courses; no learner is identified."""
    from apps.jobs.models import EngineJob
    from apps.learning.models import InteractionEvent

    events = InteractionEvent.objects.filter(course_id__in=course_ids, occurred_at__gte=start, occurred_at__lt=end)
    answers = events.filter(event_type="answer_submitted")
    answered = answers.count()
    correct = answers.filter(is_correct=True).count()
    tutor = EngineJob.objects.filter(kind="tutor_answer", course_id__in=course_ids, created_at__gte=start, created_at__lt=end)
    return {
        "active_learners": events.values("learner_id").distinct().count(),
        "events": events.count(),
        "answers_submitted": answered,
        "accuracy": round(correct / answered, 3) if answered else None,
        "tutor_requests": tutor.count(),
        "tutor_completed": tutor.filter(status="succeeded").count(),
        "consented_learners": ConsentRecord.objects.filter(course_id__in=course_ids, status="active").count(),
        "enrolled_learners": Learner.objects.filter(course_id__in=course_ids, status="active").count(),
    }


# ---------------------------------------------------------------- CSV export

EXPORTS = ("students", "instructors", "advisors", "courses", "enrollments", "teaching", "advising")


def export_csv(dataset: str) -> str:
    if dataset not in EXPORTS:
        raise invalid("dataset", "invalid")
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    if dataset in ("students", "instructors", "advisors"):
        role = dataset[:-1]
        writer.writerow(["id", "name_en", "name_ar", "email", "institution_id", "faculty", "major", "academic_year", "status", "courses"])
        for r in _people_rows(role):
            writer.writerow([r["id"], r["name"]["en"], r["name"]["ar"], r["email"] or "", r["institution_id"] or "",
                             (r["faculty"] or {}).get("name", {}).get("en", ""), (r["major"] or {}).get("name", {}).get("en", ""),
                             r["academic_year"] or "", r["status"], " ".join(c["code"] for c in r["courses"])])
    elif dataset == "courses":
        writer.writerow(["id", "code", "title_en", "title_ar", "major", "credit_hours", "term", "status", "students", "instructors"])
        for r in _all_courses():
            writer.writerow([r["id"], r["code"], r["title"]["en"], r["title"]["ar"], (r["major"] or {}).get("name", {}).get("en", ""),
                             r["credit_hours"] or "", (r["term"] or {}).get("code", ""), r["status"], r["student_count"], len(r["instructors"])])
    elif dataset in ("enrollments", "teaching"):
        role = "student" if dataset == "enrollments" else "instructor"
        writer.writerow(["user_id", "name_en", "email", "course_code", "active", "can_review", "can_publish"])
        for r in _enrollment_rows(role):
            writer.writerow([r["user_id"], r["name"]["en"], r["email"] or "", r["course"]["code"], r["active"], r["can_review"], r["can_publish"]])
    else:
        writer.writerow(["advisor_id", "student_id", "active"])
        for row in RefAdvisorAssignment.objects.order_by("advisor_id", "student_id"):
            writer.writerow([row.advisor_id, row.student_id, row.active])
    return buffer.getvalue()


def _all_courses():
    maps = catalog_maps()
    students, instructors = _course_counts()
    names = _names(sorted({i for ids in instructors.values() for i in ids}))
    return [course_row(c, maps, students, instructors, names) for c in maps["courses"].values()]


def _enrollment_rows(role):
    out, page = [], 1
    while True:
        chunk = list_enrollments(role, {"page": page, "page_size": 200})
        out.extend(chunk["items"])
        if page * 200 >= chunk["total"]:
            return out
        page += 1


# ---------------------------------------------------------------- terms, settings, administrators


def term_view(term: AcademicTerm) -> dict[str, Any]:
    courses = CourseTerm.objects.filter(term=term).count()
    return {
        "id": str(term.pk), "code": term.code, "semester": term.semester, "year": term.year,
        "name": {"en": term.name_en, "ar": term.name_ar or term.name_en},
        "academic_year": term.academic_year, "starts_on": term.starts_on.isoformat(), "ends_on": term.ends_on.isoformat(),
        "registration_opens_on": term.registration_opens_on.isoformat() if term.registration_opens_on else None,
        "registration_closes_on": term.registration_closes_on.isoformat() if term.registration_closes_on else None,
        "status": term.status, "enrollment_open": term.enrollment_open, "is_current": term.is_current, "courses": courses,
    }


def list_terms() -> list[dict[str, Any]]:
    from apps.reference.managers import require_tenant_id

    rows = sorted(AcademicTerm.objects.filter(tenant_id=require_tenant_id()), key=term_links.sort_key, reverse=True)
    return [term_view(t) for t in rows]


def settings_view() -> dict[str, Any]:
    row = default_settings()
    term = term_links.current_term()
    return {
        "name_en": row.name_en, "name_ar": row.name_ar, "default_language": row.default_language,
        "default_open_enrollment": row.default_open_enrollment,
        "current_term": term_view(term) if term else None,
        "updated_at": iso(row.updated_at) if row.pk and row.updated_at else None,
    }


def list_administrators() -> list[dict[str, Any]]:
    from .models import GROUPS
    from .permissions import capability_name, granted_capabilities

    out = []
    for account in Account.objects.filter(is_staff=True).prefetch_related("groups").order_by("university_email"):
        groups = sorted(g.name for g in account.groups.all() if g.name in GROUPS)
        out.append({
            "account_id": str(account.pk), "email": account.university_email,
            "name": {"en": account.display_name_en or account.university_email, "ar": account.display_name_ar or account.display_name_en or account.university_email},
            "is_superuser": account.is_superuser, "is_active": account.is_active, "groups": groups,
            "capabilities": [capability_name(c) for c in granted_capabilities(account)],
            "last_login": iso(account.last_login),
        })
    return out


def permission_catalog() -> dict[str, Any]:
    from .models import CAPABILITIES, GROUPS
    from .permissions import capability_name

    return {
        "capabilities": [{"id": capability_name(c), "label": label} for c, label in CAPABILITIES.items()],
        "groups": [{"name": name, "capabilities": [capability_name(c) for c in codes]} for name, codes in GROUPS.items()],
    }


def curricula() -> dict[str, Any]:
    return curriculum.list_curricula(None)

