"""HTTP tests for the catalog endpoints, always against the real config/urls.py (T-04b).

The world: faculty F1 with majors M1/M2. CA (M1, open), CB (M1, closed), CC (M2, open),
CD (M1, closed, no term). Accounts: student (CA), student2 (CB), student_new (no access),
inst_pub (CA+CB, can_publish), inst_nopub (CA, can_review only), inst_other (CC, can_publish),
advisor (assigned to student), lapsed (instructor whose membership is inactive).
"""

import re
import secrets
from urllib.parse import quote

import pytest
from django.core.cache import cache
from django.db import models
from django.test import override_settings
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent, Learner
from apps.accounts.services import provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefMembership,
    RefUser,
)
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

pytestmark = pytest.mark.django_db


class TenantRow(models.Model):
    """Test-only view of their `tenants` table: lets a second tenant exist without raw SQL."""

    id = models.TextField(primary_key=True)
    name = models.TextField()

    class Meta:
        app_label = "courses"
        managed = False
        db_table = "tenants"

API = "/api/v1"
ROLES = (
    "anonymous", "student", "student2", "student_new", "inst_pub", "inst_nopub",
    "inst_other", "advisor", "lapsed",
)


def bil(text):
    return {"ar": f"عربي {text}", "en": text}


@pytest.fixture(autouse=True)
def _settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    cache.clear()


@pytest.fixture
def world():
    password = secrets.token_urlsafe(28)
    with tenant_context():
        repo = RecordRepository()
        repo.create_faculty("faculty:f1", {"name": bil("Engineering")})
        repo.create_major("major:m1", {"name": bil("Computing"), "facultyId": "faculty:f1"})
        repo.create_major("major:m2", {"name": bil("Civil"), "facultyId": "faculty:f1"})
        courses = {
            "CA": ("major:m1", True, "Term 1", 0),
            "CB": ("major:m1", False, "Term 1", 1),
            "CC": ("major:m2", True, "Term 1", 0),
            "CD": ("major:m1", False, None, None),
        }
        for course_id, (major, is_open, term, order) in courses.items():
            raw = {"code": course_id, "title": bil(f"Title {course_id}"), "majorId": major,
                   "openEnrollment": is_open}
            if term:
                raw.update(term=term, order=order)
            repo.create_course(course_id, raw)
        spec = {
            "student": ("student", ["CA"]),
            "student2": ("student", ["CB"]),
            "student_new": ("student", []),
            "inst_pub": ("instructor", ["CA", "CB"]),
            "inst_nopub": ("instructor", ["CA"]),
            "inst_other": ("instructor", ["CC"]),
            "advisor": ("advisor", []),
            "lapsed": ("instructor", ["CA"]),
        }
        accounts = {}
        for name, (role, course_ids) in spec.items():
            ref_id = f"t04b-{name}"
            RefUser.objects.create(tenant_id="notch", id=ref_id, name=bil(f"Person {name}"))
            accounts[name] = provision_account(
                email=f"{name}@example.test", role=role, ref_user_id=ref_id,
                password=password, courses=course_ids,
            )
        for name in ("inst_pub", "inst_other", "lapsed"):
            RefCourseAccess.objects.filter(user_id=accounts[name].ref_user_id).update(
                can_publish=True, can_review=True)
        RefCourseAccess.objects.filter(user_id=accounts["inst_nopub"].ref_user_id).update(
            can_review=True)
        RefMembership.objects.filter(user_id=accounts["lapsed"].ref_user_id).update(active=False)
        RefAdvisorAssignment.objects.create(
            tenant_id="notch", advisor_id=accounts["advisor"].ref_user_id,
            student_id=accounts["student"].ref_user_id,
        )
    return accounts


def client_for(world, role, csrf=False):
    client = APIClient(enforce_csrf_checks=csrf)
    if role != "anonymous":
        client.force_login(world[role])
    return client


def call(client, method, url, body=None):
    return getattr(client, method)(API + url, body, format="json") if body is not None \
        else getattr(client, method)(API + url)


FACULTY = {"name": bil("Science")}
MAJOR = {"faculty_id": "faculty:f1", "name": bil("Physics")}
COURSE = {"major_id": "major:m1", "title": bil("Algorithms")}
STUDY_MAP = {"terms": [{"label": "Term 1", "courses": [
    {"code": "CA", "title": "Course A", "requires": []},
    {"code": "CB", "title": "Course B", "requires": ["CA"]},
]}]}


def only(*allowed, status=200, default=404):
    return {role: (status if role in allowed else default) for role in ROLES if role != "anonymous"}


PUBLISHERS = ("inst_pub", "inst_other")
READERS = ("student", "student2", "student_new", "inst_pub", "inst_nopub", "inst_other", "advisor")
MATRIX = [
    ("get", "/catalog/faculties", None, only(*READERS)),
    ("post", "/catalog/faculties", FACULTY, only(*PUBLISHERS, status=201)),
    ("post", "/catalog/majors", MAJOR, only(*PUBLISHERS, status=201)),
    ("get", "/catalog/majors/major:m1/study-map", None, only(*READERS)),
    # inst_other has can_publish elsewhere but not on CA/CB: the import is refused (404)
    ("put", "/catalog/majors/major:m1/study-map", STUDY_MAP, only("inst_pub")),
    ("post", "/catalog/courses", COURSE, only(*PUBLISHERS, status=201)),
    ("get", "/courses", None, only(*READERS)),
    ("put", "/courses/CA/major", {"major_id": "major:m2"}, only("inst_pub")),
    ("put", "/courses/CA/prerequisites", {"prerequisites": ["CB"]}, only("inst_pub")),
    ("post", "/courses/CC/enroll", None, only("student", "student2", "student_new")),
]


@pytest.mark.parametrize("method,url,body,expected", MATRIX,
                         ids=[f"{m} {u}" for m, u, _, _ in MATRIX])
@pytest.mark.parametrize("role", ROLES)
def test_role_endpoint_matrix(world, role, method, url, body, expected):
    response = call(client_for(world, role), method, url, body)
    if role == "anonymous":
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "unauthenticated"
        return
    if role == "lapsed":
        assert response.status_code == 404  # inactive membership sees nothing
        assert response.json()["error"]["code"] == "not_found"
        return
    assert response.status_code == expected[role], response.content
    if expected[role] == 404:
        assert response.json() == {"error": {
            "code": "not_found", "message": "Resource not found.", "details": {}}}


def test_matrix_covers_every_catalog_route_and_method():
    found = set()

    def walk(patterns, prefix=""):
        for pattern in patterns:
            route = prefix + str(pattern.pattern)
            if isinstance(pattern, URLResolver):
                walk(pattern.url_patterns, route)
            elif isinstance(pattern, URLPattern) and route.startswith("api/v1/"):
                cls = getattr(pattern.callback, "view_class", None)
                if cls is not None and cls.__module__ == "apps.courses.views":
                    for method in ("get", "post", "put", "delete", "patch"):
                        if hasattr(cls, method):
                            found.add((method, re.sub(r"<str:\w+>", "X", route[len("api/v1"):])))

    walk(get_resolver().url_patterns)
    covered = {(m, re.sub(r"/(major:m1|CA|CC)(?=/|$)", "/X", u)) for m, u, _, _ in MATRIX}
    assert found == covered


# --- response shapes -------------------------------------------------------------------------

COURSE_KEYS = {"id", "code", "title", "major_id", "prerequisites", "open_enrollment", "term"}


def test_create_shapes_and_audit_without_personal_data(world):
    client = client_for(world, "inst_pub")
    faculty = call(client, "post", "/catalog/faculties", FACULTY)
    assert faculty.status_code == 201
    assert set(faculty.json()) == {"id", "name", "majors"}
    assert faculty.json()["name"] == FACULTY["name"] and faculty.json()["majors"] == []
    major = call(client, "post", "/catalog/majors",
                 {"faculty_id": faculty.json()["id"], "name": bil("Physics")})
    assert major.status_code == 201
    assert set(major.json()) == {"id", "faculty_id", "name"}
    course = call(client, "post", "/catalog/courses",
                  {"major_id": major.json()["id"], "title": bil("Optics"), "code": "OPT-1"})
    assert course.status_code == 201
    assert set(course.json()) == COURSE_KEYS
    assert course.json()["major_id"] == major.json()["id"] and course.json()["code"] == "OPT-1"
    events = list(AuditEvent.objects.filter(action__startswith="catalog.").order_by("occurred_at"))
    assert [(e.action, e.entity, e.entity_id) for e in events] == [
        ("catalog.faculty_created", "faculty", faculty.json()["id"]),
        ("catalog.major_created", "major", major.json()["id"]),
        ("catalog.course_created", "course", course.json()["id"]),
    ]
    assert {e.actor_id for e in events} == {world["inst_pub"].pk}
    dump = " ".join(f"{e.action} {e.entity} {e.entity_id}" for e in events)
    for private in ("example.test", "Person", "Optics", "Physics", "عربي"):
        assert private not in dump


def test_study_map_put_returns_study_map_and_audits_major(world):
    response = call(client_for(world, "inst_pub"), "put", "/catalog/majors/major:m1/study-map",
                    STUDY_MAP)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"major", "terms"} and body["major"]["id"] == "major:m1"
    assert [c["code"] for t in body["terms"] for c in t["courses"]] == ["CA", "CB"]
    assert set(body["terms"][0]["courses"][0]) == COURSE_KEYS
    event = AuditEvent.objects.get(action="catalog.study_map_imported")
    assert (event.entity, event.entity_id) == ("major", "major:m1")


def test_course_put_endpoints_return_course_and_audit(world):
    client = client_for(world, "inst_pub")
    moved = call(client, "put", "/courses/CA/major", {"major_id": "major:m2"})
    assert moved.status_code == 200 and moved.json()["major_id"] == "major:m2"
    assert set(moved.json()) == COURSE_KEYS
    prereq = call(client, "put", "/courses/CA/prerequisites", {"prerequisites": ["CB", "CB"]})
    assert prereq.status_code == 200 and prereq.json()["prerequisites"] == ["CB"]
    assert {e.action for e in AuditEvent.objects.filter(entity="course")} == {
        "catalog.course_assigned", "catalog.prerequisites_set"}


def test_conflicts_use_envelope_and_write_no_audit(world):
    client = client_for(world, "inst_pub")
    assert call(client, "put", "/courses/CA/prerequisites", {"prerequisites": ["CB"]}).status_code == 200
    cycle = call(client, "put", "/courses/CB/prerequisites", {"prerequisites": ["CA"]})
    assert cycle.status_code == 409
    assert cycle.json()["error"]["code"] == "conflict"
    assert AuditEvent.objects.filter(action="catalog.prerequisites_set").count() == 1
    duplicate = call(client, "post", "/catalog/courses",
                     {"major_id": "major:m1", "title": bil("Title CA")})
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "conflict"
    assert not AuditEvent.objects.filter(action="catalog.course_created").exists()


# --- validation: strict keys, D9, depth, charset -----------------------------------------------

@pytest.mark.parametrize("method,url,body", [
    ("post", "/catalog/faculties", {"name": bil("X"), "extra": 1}),
    ("post", "/catalog/faculties", {"name": {**bil("X"), "fr": "x"}}),
    ("post", "/catalog/faculties", {}),
    ("post", "/catalog/faculties", {"name": {"ar": "", "en": "x"}}),
    ("post", "/catalog/majors", {"faculty_id": "faculty:f1"}),
    ("post", "/catalog/courses", {"major_id": "major:m1", "title": bil("X"), "code": "A"}),
    ("put", "/catalog/majors/major:m1/study-map", {"terms": []}),
    ("put", "/catalog/majors/major:m1/study-map", {"terms": [{"label": "T", "courses": [
        {"code": "AB", "title": "Title", "requires": [], "extra": 1}]}]}),
    ("put", "/courses/CA/major", {}),
    ("put", "/courses/CA/prerequisites", {"prerequisites": [str(i) for i in range(9)]}),
    ("put", "/courses/CA/prerequisites", {"prerequisites": "CB"}),
    ("post", "/courses/CC/enroll", {"anything": 1}),
])
def test_unknown_or_invalid_fields_are_validation_errors(world, method, url, body):
    role = "student_new" if url.endswith("/enroll") else "inst_pub"
    response = call(client_for(world, role), method, url, body)
    assert response.status_code == 400, response.content
    assert response.json()["error"]["code"] == "validation_error"
    assert response.json()["error"]["details"]


@pytest.mark.parametrize("method,url,body", [
    ("post", "/catalog/faculties", {"name": bil("X"), "email": "a@b.test"}),
    ("post", "/catalog/majors", {**MAJOR, "display_name": "Ann"}),
    ("post", "/catalog/courses", {**COURSE, "elapsed_ms": 3}),
    ("put", "/catalog/majors/major:m1/study-map", {"terms": [{"label": "T", "courses": [
        {"code": "AB", "title": "Title", "requires": [], "answer": "q"}]}]}),
    ("put", "/courses/CA/major", {"major_id": "major:m2", "learner_id": "x"}),
    ("put", "/courses/CA/prerequisites", {"prerequisites": [], "user_id": "x"}),
    ("post", "/courses/CC/enroll", {"password": "x"}),
])
def test_d9_banned_keys_are_forbidden_field(world, method, url, body):
    role = "student_new" if url.endswith("/enroll") else "inst_pub"
    response = call(client_for(world, role), method, url, body)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "forbidden_field"
    assert response.json()["error"]["details"]


def test_name_key_is_allowed_only_as_the_bilingual_object(world):
    client = client_for(world, "inst_pub")
    assert call(client, "post", "/catalog/faculties", FACULTY).status_code == 201
    nested = call(client, "post", "/catalog/faculties",
                  {"name": {**bil("X"), "name": "Ann"}})
    assert nested.status_code == 400 and nested.json()["error"]["code"] == "forbidden_field"


def test_authorization_runs_before_validation(world):
    bad = {"unknown": 1}
    for role in ("student", "inst_nopub", "advisor"):
        response = call(client_for(world, role), "post", "/catalog/faculties", bad)
        assert response.status_code == 404
    other = call(client_for(world, "inst_other"), "put", "/courses/CA/major", bad)
    assert other.status_code == 404


def test_json_depth_charset_and_nul_rules_match_accounts(world):
    client = client_for(world, "inst_pub")
    deep = {"name": bil("x")}
    node = deep
    for _ in range(40):
        node["n"] = {}
        node = node["n"]
    assert call(client, "post", "/catalog/faculties", deep).status_code == 400
    bad_charset = client.post(API + "/catalog/faculties", b"{}",
                              content_type="application/json; charset=utf-7")
    assert bad_charset.status_code == 400
    assert bad_charset.json()["error"]["code"] == "validation_error"
    nul = call(client, "post", "/catalog/faculties", {"name": {"ar": "a\u0000b", "en": "x"}})
    assert nul.status_code == 400 and nul.json()["error"]["code"] == "validation_error"
    multipart = client.post(API + "/catalog/faculties", {"name": "x"}, format="multipart")
    assert multipart.status_code == 415


@pytest.mark.parametrize("route", ["/courses/a%00b/major", "/courses/a%00b/prerequisites",
                                   "/courses/a%00b/enroll", "/catalog/majors/a%00b/study-map"])
def test_nul_and_overlong_route_ids_are_plain_404(world, route):
    client = client_for(world, "inst_pub")
    method = "get" if "study-map" in route else ("post" if "enroll" in route else "put")
    body = None if method == "get" else {"major_id": "x", "prerequisites": []}
    for url in (route, route.replace("a%00b", "x" * 161)):
        response = call(client, method, url, body)
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"


# --- CSRF and authentication ------------------------------------------------------------------

WRITES = [row for row in MATRIX if row[0] != "get"]


@pytest.mark.parametrize("method,url,body,_", WRITES, ids=[f"{m} {u}" for m, u, _, _ in WRITES])
def test_writes_enforce_csrf_and_anonymous_is_401_first(world, method, url, body, _):
    role = "student_new" if url.endswith("/enroll") else "inst_pub"
    response = call(client_for(world, role, csrf=True), method, url, body)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "csrf_failed"
    anonymous = call(client_for(world, "anonymous", csrf=True), method, url, body)
    assert anonymous.status_code == 401


def test_get_endpoints_need_no_csrf(world):
    client = client_for(world, "student", csrf=True)
    assert call(client, "get", "/courses").status_code == 200
    assert call(client, "get", "/catalog/faculties").status_code == 200


# --- 404, never 403, and nothing leaks ----------------------------------------------------------

def test_unknown_other_course_and_other_tenant_ids_answer_identically(world):
    TenantRow.objects.create(id="other-tenant", name="Other")
    with override_settings(NOTCH_TENANT_ID="other-tenant"):
        with tenant_context():
            repo = RecordRepository()
            repo.create_faculty("faculty:alien", {"name": bil("Alien")})
            repo.create_major("major:alien", {"name": bil("Alien"), "facultyId": "faculty:alien"})
            repo.create_course("ALIEN", {"code": "ALIEN", "title": bil("Alien"),
                                         "majorId": "major:alien", "openEnrollment": True})
    publisher = client_for(world, "inst_pub")
    student = client_for(world, "student_new")
    cases = []
    for course_id in ("NOSUCH", "CC", "ALIEN"):  # unknown / a course I do not publish / other tenant
        cases.append(call(publisher, "put", f"/courses/{course_id}/major", {"major_id": "major:m1"}))
        cases.append(call(publisher, "put", f"/courses/{course_id}/prerequisites",
                          {"prerequisites": []}))
    for course_id in ("NOSUCH", "ALIEN", "CB"):  # unknown / other tenant / closed
        cases.append(call(student, "post", f"/courses/{course_id}/enroll"))
    for major_id in ("major:nosuch", "major:alien"):
        cases.append(call(student, "get", f"/catalog/majors/{major_id}/study-map"))
    assert {r.status_code for r in cases} == {404}
    assert {r.content for r in cases} == {cases[0].content}
    listing = call(student, "get", "/courses").json()["items"]
    assert "ALIEN" not in {c["id"] for c in listing}
    faculties = call(student, "get", "/catalog/faculties").json()
    assert "faculty:alien" not in str(faculties)
    assert not Learner.objects.filter(account=world["student_new"]).exists()


def test_prerequisite_pointing_at_unseen_or_unknown_course_is_404(world):
    client = client_for(world, "inst_pub")
    unseen = call(client, "put", "/courses/CA/prerequisites", {"prerequisites": ["CC"]})
    unknown = call(client, "put", "/courses/CA/prerequisites", {"prerequisites": ["NOSUCH"]})
    assert unseen.status_code == unknown.status_code == 404
    assert unseen.content == unknown.content


def test_creating_courses_needs_publish_on_any_course_modifying_needs_that_course(world):
    other = client_for(world, "inst_other")
    created = call(other, "post", "/catalog/courses", COURSE)
    assert created.status_code == 201
    new_id = created.json()["id"]
    # the creator gets publish access to the new course, so they may now modify it ...
    assert call(other, "put", f"/courses/{new_id}/major", {"major_id": "major:m2"}).status_code == 200
    # ... but not other people's courses, and inst_pub cannot touch theirs
    assert call(other, "put", "/courses/CA/major", {"major_id": "major:m2"}).status_code == 404
    assert call(client_for(world, "inst_pub"), "put", f"/courses/{new_id}/major",
                {"major_id": "major:m2"}).status_code == 404


# --- read scope ----------------------------------------------------------------------------------

def page(client, query=""):
    return call(client, "get", f"/courses{query}")


def test_courses_listing_shows_only_mine_plus_open_enrollment(world):
    ids = lambda role: {c["id"] for c in page(client_for(world, role)).json()["items"]}  # noqa: E731
    assert ids("student") == {"CA", "CC"}  # CB/CD are closed and not mine
    assert ids("student2") == {"CA", "CB", "CC"}
    assert ids("student_new") == {"CA", "CC"}
    assert ids("inst_pub") == {"CA", "CB", "CC"}
    assert ids("advisor") == {"CA", "CC"}  # assigned student's course + open
    assert "CD" not in ids("inst_pub")


def test_courses_pagination_limit_cursor_and_bad_input(world):
    client = client_for(world, "student2")
    first = page(client, "?limit=2").json()
    assert len(first["items"]) == 2 and first["next_cursor"]
    second = page(client, f"?limit=2&cursor={first['next_cursor']}").json()
    assert second["next_cursor"] is None
    assert {c["id"] for c in first["items"] + second["items"]} == {"CA", "CB", "CC"}
    for query in ("?limit=0", "?limit=201", "?limit=x", "?cursor=!!!", "?cursor=" + "a" * 600,
                  "?unknown=1"):
        response = page(client, query)
        assert response.status_code == 400, query
        assert response.json()["error"]["code"] == "validation_error"
    assert page(client, "?email=a@b.test").json()["error"]["code"] == "forbidden_field"


def test_study_map_get_hides_courses_the_caller_cannot_see(world):
    body = call(client_for(world, "student"), "get", "/catalog/majors/major:m1/study-map").json()
    assert [c["id"] for t in body["terms"] for c in t["courses"]] == ["CA"]
    assert "CB" not in str(body) and "Title CB" not in str(body)
    own = call(client_for(world, "student2"), "get", "/catalog/majors/major:m1/study-map").json()
    assert [c["id"] for t in own["terms"] for c in t["courses"]] == ["CA", "CB"]
    assert call(client_for(world, "inst_other"), "get",
                "/catalog/majors/major:m2/study-map").status_code == 200


def test_faculties_listing_shape(world):
    body = call(client_for(world, "student"), "get", "/catalog/faculties").json()
    assert [f["id"] for f in body] == ["faculty:f1"]
    assert {m["id"] for m in body[0]["majors"]} == {"major:m1", "major:m2"}
    assert set(body[0]["majors"][0]) == {"id", "faculty_id", "name"}


# --- enrollment -------------------------------------------------------------------------------

def test_enroll_is_idempotent_creates_learner_and_returns_me(world):
    account = world["student_new"]
    client = client_for(world, "student_new")
    audits_before = AuditEvent.objects.filter(actor=account).count()  # account.create
    first = call(client, "post", "/courses/CC/enroll")
    second = call(client, "post", "/courses/CC/enroll")
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json() == call(client, "get", "/me").json()
    assert {"course_id": "CC", "access_role": "student", "can_review": False,
            "can_publish": False, "consent": "none"} in first.json()["courses"]
    assert Learner.objects.filter(account=account, course_id="CC").count() == 1
    with tenant_context():
        rows = RefCourseAccess.objects.filter(user_id=account.ref_user_id, course_id="CC")
        assert [(r.access_role, r.active, r.can_review, r.can_publish) for r in rows] == [
            ("student", True, False, False)]
    assert "learner" not in first.content.decode().lower()
    assert AuditEvent.objects.filter(actor=account).count() == audits_before  # no course trail


def test_enroll_refuses_closed_course_non_students_and_revoked_access(world):
    student = client_for(world, "student_new")
    assert call(student, "post", "/courses/CB/enroll").status_code == 404
    assert call(student, "post", "/courses/CD/enroll").status_code == 404
    for role in ("inst_pub", "inst_nopub", "advisor", "lapsed"):
        assert call(client_for(world, role), "post", "/courses/CC/enroll").status_code == 404
    assert not Learner.objects.filter(account=world["student_new"]).exists()
    assert not Learner.objects.filter(account__in=[world["inst_pub"], world["advisor"]]).exists()
    with tenant_context():
        RefCourseAccess.objects.filter(
            user_id=world["student"].ref_user_id, course_id="CA").update(active=False)
    assert call(client_for(world, "student"), "post", "/courses/CA/enroll").status_code == 404
    with tenant_context():
        assert not RefCourseAccess.objects.get(
            user_id=world["student"].ref_user_id, course_id="CA").active


def test_enroll_already_enrolled_stays_200_after_course_closes_but_new_caller_gets_404(world):
    # D28(3): idempotent for an enrolled student even when the course is no longer open
    with tenant_context():
        repo = RecordRepository()
        raw = to_json(repo.get_course("CA").data)
        repo.update_course("CA", {**raw, "openEnrollment": False})
    assert call(client_for(world, "student"), "post", "/courses/CA/enroll").status_code == 200
    assert call(client_for(world, "student2"), "post", "/courses/CB/enroll").status_code == 200
    assert call(client_for(world, "student_new"), "post", "/courses/CA/enroll").status_code == 404
    assert not Learner.objects.filter(account=world["student_new"]).exists()


def test_enroll_into_course_already_taught_by_membership_role_mismatch_is_404(world):
    # a student membership with a stray instructor access row must not be "enrolled" over it
    with tenant_context():
        RefCourseAccess.objects.filter(
            user_id=world["student"].ref_user_id, course_id="CA").update(access_role="instructor")
    assert call(client_for(world, "student"), "post", "/courses/CA/enroll").status_code == 404


def test_enrolled_student_then_sees_course_in_list_and_me(world):
    client = client_for(world, "student_new")
    call(client, "post", "/courses/CC/enroll")
    assert "CC" in {c["id"] for c in page(client).json()["items"]}
    assert "CC" in {c["course_id"] for c in call(client, "get", "/me").json()["courses"]}


def test_enroll_does_not_touch_another_users_data(world):
    before = Learner.objects.count()
    call(client_for(world, "student_new"), "post", "/courses/CC/enroll")
    assert Learner.objects.count() == before + 1
    assert not Learner.objects.filter(account=world["student"], course_id="CC").exists()
    assert Account.objects.filter(pk=world["student"].pk).exists()


# --- QA round 1 blockers ----------------------------------------------------------------------

@pytest.mark.parametrize("cursor", ["%E2%98%83", "%C3%A9", "%00", "a%20b", "!!!!", "====", "%F0%9F%98%80"])
def test_non_ascii_or_malformed_cursor_is_400_validation_error(world, cursor):
    response = call(client_for(world, "student"), "get", f"/courses?cursor={cursor}")
    assert response.status_code == 400, response.content
    assert response.json()["error"]["code"] == "validation_error"
    assert set(response.json()["error"]) == {"code", "message", "details"}


OPAQUE_COURSE = "Legacy CS 101 ä"  # space and non-ASCII: valid opaque ids in the reference data
OPAQUE_MAJOR = "Legacy Major 1"


@pytest.fixture
def legacy(world):
    with tenant_context():
        repo = RecordRepository()
        repo.create_major(OPAQUE_MAJOR, {"name": bil("Legacy"), "facultyId": "faculty:f1"})
        repo.create_course(OPAQUE_COURSE, {
            "code": "LEG101", "title": bil("Legacy"), "majorId": "major:m1", "openEnrollment": False})
        RefCourseAccess(
            tenant_id="notch", user_id=world["inst_pub"].ref_user_id, course_id=OPAQUE_COURSE,
            access_role="instructor", active=True, can_review=True, can_publish=True).save(force_insert=True)
    return world


@pytest.mark.parametrize("route,body", [
    (f"/courses/{quote(OPAQUE_COURSE, safe='')}/prerequisites", {"prerequisites": ["CA"]}),
    (f"/courses/{quote(OPAQUE_COURSE, safe='')}/major", {"major_id": "major:m2"}),
    (f"/catalog/majors/{quote(OPAQUE_MAJOR, safe='')}/study-map", STUDY_MAP),
])
def test_opaque_legacy_ids_never_crash_the_audit_hook(legacy, route, body):
    before = AuditEvent.objects.count()
    response = call(client_for(legacy, "inst_pub"), "put", route, body)
    assert response.status_code == 200, response.content
    assert AuditEvent.objects.count() == before + 1
    event = AuditEvent.objects.order_by("-occurred_at", "-pk").first()
    assert re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9:._-]{0,159}", event.entity_id)
    assert "Legacy" not in event.entity_id and " " not in event.entity_id


# --- R2-B1: prerequisites only name courses the caller can see --------------------------------

def test_prerequisites_hide_closed_courses_the_caller_cannot_see(world):
    with tenant_context():
        repo = RecordRepository()
        raw = to_json(repo.get_course("CA").data)
        repo.update_course("CA", {**raw, "prerequisites": ["CB", "CC"]})  # CB closed, CC open
    for role in ("student", "inst_nopub", "student_new", "advisor"):
        client = client_for(world, role)
        listing = page(client)
        study_map = call(client, "get", "/catalog/majors/major:m1/study-map")
        assert listing.status_code == study_map.status_code == 200
        for response in (listing, study_map):
            assert '"CB"' not in response.content.decode(), (role, response.content)
        ca = next(c for c in listing.json()["items"] if c["id"] == "CA")
        assert ca["prerequisites"] == ["CC"]
    # the instructor who owns CB sees it
    owner = page(client_for(world, "inst_pub")).json()["items"]
    assert next(c for c in owner if c["id"] == "CA")["prerequisites"] == ["CB", "CC"]
    # and the response to a major assignment does not leak either for a publisher without CB
    with tenant_context():
        RefCourseAccess.objects.filter(
            user_id=world["inst_pub"].ref_user_id, course_id="CB").delete()
    again = call(client_for(world, "inst_pub"), "put", "/courses/CA/major", {"major_id": "major:m1"})
    assert again.status_code == 200 and again.json()["prerequisites"] == ["CC"]
    assert '"CB"' not in again.content.decode()
