"""Service-level read-scope fixes (T-04b): get_study_map and catalog() must not leak.

Review note (T-04-review): get_study_map returned every course of a major and catalog() returned
locked ids for all courses, whoever asked. Permissions rule 1: filter by course membership.
"""

import pytest

from apps.courses.services import catalog, get_study_map, list_visible_courses
from apps.courses.tests.conftest import create_ref_actor
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

pytestmark = pytest.mark.django_db


def bil(text):
    return {"ar": f"عربي {text}", "en": text}


@pytest.fixture
def scope(tenant_ctx):
    repo = RecordRepository()
    repo.create_faculty("faculty:f1", {"name": bil("F")})
    repo.create_major("major:m1", {"name": bil("M"), "facultyId": "faculty:f1"})
    mine = {"code": "MINE", "title": bil("Mine"), "majorId": "major:m1", "openEnrollment": False,
            "term": "T1", "order": 0, "prerequisites": ["GATE"]}
    secret = {"code": "SECRET", "title": bil("Secret"), "majorId": "major:m1",
              "openEnrollment": False, "term": "T3", "order": 3, "prerequisites": ["GATE"]}
    gate = {"code": "GATE", "title": bil("Gate"), "majorId": "major:m1", "openEnrollment": True,
            "term": "T2", "order": 2}
    for cid, raw in (("MINE", mine), ("SECRET", secret), ("GATE", gate)):
        repo.create_course(cid, raw)
    student = create_ref_actor("s-1", "student", course_id="MINE")
    other = create_ref_actor("s-2", "student", course_id="SECRET")
    return student, other


def test_study_map_only_lists_courses_the_actor_may_see(scope):
    student, other = scope
    ids = lambda who: [c["id"] for t in get_study_map(who, "major:m1")["terms"]  # noqa: E731
                       for c in t["courses"]]
    assert ids(student) == ["MINE", "GATE"]  # SECRET is closed and not theirs
    assert ids(other) == ["GATE", "SECRET"]
    assert "SECRET" not in str(get_study_map(student, "major:m1"))


def test_study_map_drops_terms_with_no_visible_course(scope):
    student, _ = scope
    assert [t["label"] for t in get_study_map(student, "major:m1")["terms"]] == ["T1", "T2"]


def test_catalog_locked_never_names_courses_the_actor_cannot_see(scope):
    student, _ = scope
    standing = {"GATE": {"assessable": 10, "secure": 0}}
    result = catalog(student, standing=standing)
    assert [c["id"] for c in result["courses"]] == ["MINE"]
    assert result["locked"] == ["MINE"]  # SECRET is also locked by GATE, but it is not theirs


def test_prerequisites_never_name_courses_the_actor_cannot_see(scope):
    # R2-B1: MINE (theirs) requires GATE (open) and SECRET (closed, someone else's)
    student, other = scope
    repo = RecordRepository()
    raw = to_json(repo.get_course("MINE").data)
    repo.update_course("MINE", {**raw, "prerequisites": ["GATE", "SECRET", "MISSING"]})
    for body in (
        list_visible_courses(student),
        get_study_map(student, "major:m1"),
        catalog(student),
    ):
        text = str(body)
        assert "SECRET" not in text and "MISSING" not in text, body
    prereqs = {c["id"]: c["prerequisites"] for c in list_visible_courses(student)["items"]}
    assert prereqs["MINE"] == ["GATE"]  # open courses stay named, in stored order
    # the owner of SECRET and its prerequisites still see their own course
    assert {c["id"]: c["prerequisites"] for c in list_visible_courses(other)["items"]}[
        "SECRET"] == ["GATE"]
    mine_for_other = next(
        c for t in get_study_map(other, "major:m1")["terms"] for c in t["courses"]
        if c["id"] == "GATE")
    assert mine_for_other["prerequisites"] == []
