"""Mandatory academic term per course, the shared current term, and the initial Fall 2026 backfill."""

import importlib

import pytest
from django.apps import apps as django_apps
from django.db import IntegrityError, connection, transaction

from apps.administration.models import AcademicProfile, AcademicTerm, CourseTerm
from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository

from .test_admin_portal import client, fast_hashing, in_tenant, world  # noqa: F401  (shared fixtures)

pytestmark = pytest.mark.django_db
COURSE = {"code": "CET442", "title": {"en": "Machine Learning", "ar": "تعلم الآلة"}, "major_id": "M1"}


def make_term(api, semester, year, start, end):
    response = api.post("/api/v1/admin/terms", {"semester": semester, "year": year, "starts_on": start, "ends_on": end}, format="json")
    assert response.status_code == 201, response.data
    return response.data


def error_fields(response):
    return response.data["error"]["details"]


def test_migration_created_fall_2026_as_the_current_term(world):
    term = in_tenant(lambda: AcademicTerm.objects.get(semester="fall", year=2026))
    assert term.is_current and term.code == "fall-2026" and (term.name_en, term.name_ar) == ("Fall 2026", "خريف 2026")


def test_create_course_in_fall_2026_and_spring_2027(world):
    api = client(world, "admin")
    fall = api.post("/api/v1/admin/courses", {**COURSE, "semester": "fall", "year": 2026}, format="json")
    assert fall.status_code == 201, fall.data
    assert (fall.data["term"]["semester"], fall.data["term"]["year"], fall.data["term"]["is_current"]) == ("fall", 2026, True)
    make_term(api, "spring", 2027, "2027-02-01", "2027-06-15")
    spring = api.post("/api/v1/admin/courses", {**COURSE, "code": "CET443", "semester": "spring", "year": 2027}, format="json")
    assert spring.status_code == 201, spring.data
    assert spring.data["term"]["code"] == "spring-2027" and spring.data["term"]["is_current"] is False
    # The link row is real: one per course, pointing at the term.
    assert in_tenant(lambda: CourseTerm.objects.get(course_id=spring.data["id"]).term.code) == "spring-2027"


@pytest.mark.parametrize("body, field, code", [
    ({"semester": "fall"}, "year", "required"),
    ({"year": 2026}, "semester", "required"),
    ({}, "semester", "required"),
    ({"semester": "winter", "year": 2026}, "semester", "invalid"),
    ({"semester": "fall", "year": "2026"}, "year", "invalid"),
    ({"semester": "fall", "year": 1999}, "year", "invalid"),
    ({"semester": "summer", "year": 2030}, "term", "unknown"),
    ({"term_id": "00000000-0000-0000-0000-000000000000"}, "term_id", "unknown"),
    ({"term_id": "not-a-uuid"}, "term_id", "unknown"),
])
def test_course_creation_requires_a_valid_existing_term(world, body, field, code):
    api = client(world, "admin")
    before = in_tenant(lambda: len(RecordRepository().list_courses()))
    response = api.post("/api/v1/admin/courses", {**COURSE, **body}, format="json")
    assert response.status_code == 400 and error_fields(response) == {field: [code]}
    assert in_tenant(lambda: len(RecordRepository().list_courses())) == before  # nothing written


def test_the_database_refuses_a_course_link_without_a_term(world):
    with tenant_context(), pytest.raises(IntegrityError), transaction.atomic():
        CourseTerm.objects.create(tenant_id="notch", course_id="CML", term_id=None)


def test_moving_a_course_with_students_needs_confirmation_and_keeps_enrollments(world):
    api = client(world, "admin")
    spring = make_term(api, "spring", 2027, "2027-02-01", "2027-06-15")
    with tenant_context():
        CourseTerm.objects.create(tenant_id="notch", course_id="CML", term=AcademicTerm.objects.get(code="fall-2026"))
    refused = api.patch("/api/v1/admin/courses/CML", {"term_id": spring["id"]}, format="json")
    assert refused.status_code == 409 and error_fields(refused) == {"term": ["confirm_required"]}
    moved = api.patch("/api/v1/admin/courses/CML", {"term_id": spring["id"], "confirm_term_change": True}, format="json")
    assert moved.status_code == 200 and moved.data["term"]["code"] == "spring-2027"
    assert in_tenant(lambda: RefCourseAccess.objects.filter(course_id="CML", user_id="w-student", active=True).exists())
    actions = set(api.get("/api/v1/admin/activity").data["actions"])
    assert "catalog.course_term_changed" in actions


def test_every_portal_reads_the_same_current_term_and_courses_keep_their_own(world):
    api = client(world, "admin")
    course = api.post("/api/v1/admin/courses", {**COURSE, "semester": "fall", "year": 2026, "open_enrollment": True}, format="json").data
    for who in ("student", "instructor", "advisor", "admin"):
        current = client(world, who).get("/api/v1/academic-terms/current")
        assert current.status_code == 200 and current.data["term"]["code"] == "fall-2026", who
    spring = make_term(api, "spring", 2027, "2027-02-01", "2027-06-15")
    assert api.post(f"/api/v1/admin/terms/{spring['id']}/current", format="json").status_code == 200
    for who in ("student", "instructor", "advisor", "admin"):
        assert client(world, who).get("/api/v1/academic-terms/current").data["term"]["code"] == "spring-2027", who
    # Changing the current term does not move existing courses.
    assert api.get(f"/api/v1/admin/courses/{course['id']}").data["term"]["code"] == "fall-2026"
    listed = {c["id"]: c for c in client(world, "student").get("/api/v1/courses").json()["items"]}
    assert listed[course["id"]]["term"]["code"] == "fall-2026" and listed[course["id"]]["term"]["is_current"] is False
    assert client(world, "anonymous").get("/api/v1/academic-terms/current").status_code in (401, 403)


@pytest.mark.parametrize("who", ["student", "instructor", "advisor"])
def test_academic_users_cannot_change_terms(world, who):
    api = client(world, who)
    term_id = in_tenant(lambda: str(AcademicTerm.objects.get(code="fall-2026").pk))
    assert api.post("/api/v1/admin/terms", {"semester": "spring", "year": 2027, "starts_on": "2027-02-01", "ends_on": "2027-06-15"},
                    format="json").status_code == 404
    assert api.post(f"/api/v1/admin/terms/{term_id}/current", format="json").status_code == 404
    assert api.patch(f"/api/v1/admin/terms/{term_id}", {"year": 2030}, format="json").status_code == 404
    assert api.patch("/api/v1/admin/courses/CML", {"semester": "fall", "year": 2026}, format="json").status_code == 404


def test_term_validation_duplicates_and_safe_edits(world):
    api = client(world, "admin")
    duplicate = api.post("/api/v1/admin/terms", {"semester": "fall", "year": 2026, "starts_on": "2026-09-01", "ends_on": "2027-01-31"}, format="json")
    assert duplicate.status_code == 409 and error_fields(duplicate) == {"term": ["duplicate"]}
    for body, field in (({"semester": "autumn", "year": 2027}, "semester"), ({"semester": "fall", "year": 3000}, "year"),
                        ({"year": 2027}, "semester")):
        bad = api.post("/api/v1/admin/terms", {**body, "starts_on": "2027-09-01", "ends_on": "2028-01-31"}, format="json")
        assert bad.status_code == 400 and field in error_fields(bad), body
    api.post("/api/v1/admin/courses", {**COURSE, "semester": "fall", "year": 2026}, format="json")
    fall = next(t for t in api.get("/api/v1/admin/terms").data if t["code"] == "fall-2026")
    assert fall["courses"] >= 1
    renamed = api.patch(f"/api/v1/admin/terms/{fall['id']}", {"year": 2027}, format="json")
    assert renamed.status_code == 409 and error_fields(renamed) == {"term": ["has_courses"]}
    summer = make_term(api, "summer", 2027, "2027-07-01", "2027-08-31")
    clash = api.patch(f"/api/v1/admin/terms/{summer['id']}", {"semester": "fall", "year": 2026}, format="json")
    assert clash.status_code == 409
    fixed = api.patch(f"/api/v1/admin/terms/{summer['id']}", {"year": 2028}, format="json")
    assert fixed.status_code == 200 and fixed.data["code"] == "summer-2028" and fixed.data["name"]["en"] == "Summer 2028"


def test_admin_course_list_filters_by_year_and_semester(world):
    api = client(world, "admin")
    make_term(api, "spring", 2027, "2027-02-01", "2027-06-15")
    api.post("/api/v1/admin/courses", {**COURSE, "semester": "fall", "year": 2026}, format="json")
    api.post("/api/v1/admin/courses", {**COURSE, "code": "CET443", "semester": "spring", "year": 2027}, format="json")
    codes = lambda q: sorted(c["code"] for c in api.get(f"/api/v1/admin/courses?{q}").data["items"])  # noqa: E731
    assert codes("year=2027") == ["CET443"]
    assert codes("semester=fall") == ["CET442"]
    assert codes("year=2026&semester=spring") == []


def test_study_year_is_limited_to_four(world):
    api = client(world, "admin")
    base = {"name_en": "Year Test", "email": "year@example.test", "faculty_id": "F1", "major_id": "M1"}
    assert api.post("/api/v1/admin/students", {**base, "academic_year": 5}, format="json").status_code == 400
    ok = api.post("/api/v1/admin/students", {**base, "academic_year": 4}, format="json")
    assert ok.status_code == 201, ok.data
    with tenant_context(), pytest.raises(IntegrityError), transaction.atomic():
        profile = AcademicProfile.objects.get(account__university_email="year@example.test")
        profile.academic_year = 5
        profile.save()


class _Editor:
    connection = connection


def test_backfill_links_unlinked_courses_to_fall_2026_and_keeps_existing_links(world):
    """Runs the migration's data step again on courses created after it: legacy courses get Fall 2026."""
    migration = importlib.import_module("apps.administration.migrations.0004_academic_term_semester_course_term")
    api = client(world, "admin")
    spring = make_term(api, "spring", 2027, "2027-02-01", "2027-06-15")
    with tenant_context():
        CourseTerm.objects.create(tenant_id="notch", course_id="CNN", term=AcademicTerm.objects.get(pk=spring["id"]))
        assert not CourseTerm.objects.filter(course_id="CML").exists()
    with tenant_context():
        migration.assign_initial_term(django_apps, _Editor())
    with tenant_context():
        links = dict(CourseTerm.objects.filter(course_id__in=["CML", "CNN"]).values_list("course_id", "term__code"))
        assert links == {"CML": "fall-2026", "CNN": "spring-2027"}
        assert AcademicTerm.objects.filter(semester="fall", year=2026).count() == 1  # no duplicate term
        assert list(AcademicTerm.objects.filter(is_current=True).values_list("code", flat=True)) == ["fall-2026"]
        # Enrollments and course records are untouched.
        assert RefCourseAccess.objects.filter(course_id="CML", user_id="w-student", active=True).exists()
        assert RecordRepository().get_course("CML").data.code == "CET351"
