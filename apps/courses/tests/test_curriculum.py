"""Official curriculum: validation, admin-only drafts, explicit publication and version isolation."""

import copy

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent
from apps.accounts.services import provision_account
from apps.core.middleware import tenant_context
from apps.courses.curriculum_domain import blocking, curriculum_issues, warnings
from apps.reference.models import RefRecord, RefUser
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

pytestmark = pytest.mark.django_db
API = "/api/v1/admin/curricula"


def course(code, title=None, prerequisites=(), **extra):
    return {"code": code, "title": title or f"Course {code}", "prerequisites": list(prerequisites), **extra}


def sample(major="M1"):
    return {
        "majorId": major,
        "label": "2026",
        "programTitle": "Computer Science Technology Program",
        "source": {"fileName": "sut_study_map.pdf", "mediaType": "application/pdf", "pages": 81},
        "levels": [
            {"level": 1, "label": "Level 1", "terms": [
                {"label": "Fall", "courses": [course("CET111", creditHours=3, sourcePage=2), course("GEN111")]},
                {"label": "Spring", "courses": [course("CET112", prerequisites=["CET111"]), course("HUMUE1", "University Elective I", kind="elective")]},
            ], "courses": [course("CET191", "CET Internship I", kind="internship")]},
            {"level": 2, "label": "Level 2", "terms": [
                {"label": "Fall", "courses": [course("CET211", prerequisites=["CET112"])]},
            ]},
        ],
        "electiveGroups": [
            {"code": "HUMUE1", "title": "University Elective I", "select": 1,
             "options": [{"code": "HUM141", "title": "Principles of Economics"}, {"code": "HUM131", "title": "Innovation"}]},
        ],
    }


def codes(issues):
    return sorted({i["code"] for i in issues})


# --- pure validation -------------------------------------------------------------------


def test_a_consistent_curriculum_has_no_issues():
    assert curriculum_issues(sample()) == []


def test_every_problem_is_reported_and_nothing_is_dropped():
    draft = sample()
    fall = draft["levels"][0]["terms"][0]["courses"]
    fall.append(course("CET111"))  # duplicate code
    fall.append(course("GEN112", prerequisites=["GEN011"]))  # remedial course outside the map
    draft["levels"][1]["terms"][0]["courses"].append(course("CET212", prerequisites=["CET212"]))
    draft["levels"][1]["terms"].append({"label": "Spring", "courses": []})
    draft["levels"][0]["terms"][1]["courses"].append(course("CET3E1", kind="elective"))
    draft["electiveGroups"].append({"code": "CET4E1", "title": "CS Major Elective II", "options": []})
    issues = curriculum_issues(draft)
    assert set(blocking(issues)) == {
        "duplicate_code", "self_prerequisite", "empty_term", "elective_without_group", "empty_elective_group",
    }
    assert set(warnings(issues)) == {"unresolved_prerequisite", "elective_select_unstated", "unused_elective_group"}
    unresolved = next(i for i in issues if i["code"] == "unresolved_prerequisite")
    assert "GEN011" in unresolved["message"] and unresolved["path"] == "levels[0].terms[0].courses[3]"
    assert len(draft["levels"][0]["terms"][0]["courses"]) == 4  # validation never edits the draft


def test_prerequisite_cycles_and_misplaced_prerequisites():
    draft = sample()
    draft["levels"][0]["terms"][0]["courses"][0]["prerequisites"] = ["CET211"]
    issues = curriculum_issues(draft)
    cycle = next(i for i in issues if i["code"] == "prerequisite_cycle")
    assert cycle["severity"] == "error" and "CET111 -> CET211 -> CET112 -> CET111" in cycle["message"]
    assert "prerequisite_not_earlier" in codes(issues)


def test_elective_rules_do_not_assume_one_course():
    draft = sample()
    group = draft["electiveGroups"][0]
    group["select"] = 2
    assert curriculum_issues(draft) == []
    group["select"] = 3
    assert codes(curriculum_issues(draft)) == ["invalid_elective_select"]
    group["select"] = None
    assert codes(curriculum_issues(draft)) == ["elective_select_unstated"]


def test_platform_courses_are_linked_only_explicitly():
    platform = {"C-ID-1": {"code": "CET111", "majorId": "M1"}, "C-ID-2": {"code": "CET999", "majorId": "M1"}}
    draft = sample()
    assert codes(curriculum_issues(draft, platform)) == ["unlinked_existing_course"]
    first = draft["levels"][0]["terms"][0]["courses"][0]
    first["courseId"] = "C-ID-1"
    assert curriculum_issues(draft, platform) == []
    draft["levels"][0]["terms"][0]["courses"][1]["courseId"] = "C-ID-1"
    assert "duplicate_course_link" in blocking(curriculum_issues(draft, platform))
    first["courseId"] = "missing"
    assert "unknown_course_link" in blocking(curriculum_issues(draft, platform))
    first["courseId"] = "C-ID-2"
    assert "course_link_code_mismatch" in warnings(curriculum_issues(draft, platform))


# --- admin API ---------------------------------------------------------------------------


@pytest.fixture
def world():
    with tenant_context():
        repo = RecordRepository()
        repo.create_faculty("F1", {"name": {"ar": "كلية", "en": "Faculty"}})
        repo.create_major("M1", {"name": {"ar": "تخصص", "en": "Major"}, "facultyId": "F1"})
        repo.create_course("CA", {"code": "CET111", "title": {"ar": "مقرر", "en": "Course"}, "majorId": "M1"})
        RefUser.objects.create(tenant_id="notch", id="cur-student", name={"ar": "طالب", "en": "Student"})
        RefUser.objects.create(tenant_id="notch", id="cur-inst", name={"ar": "مدرس", "en": "Instructor"})
    accounts = {
        "student": provision_account(email="cur-student@example.test", role="student", ref_user_id="cur-student",
                                     password="Correct-Horse-9!", courses=["CA"]),
        "instructor": provision_account(email="cur-inst@example.test", role="instructor", ref_user_id="cur-inst",
                                        password="Correct-Horse-9!", courses=["CA"]),
        "admin": Account.objects.create_user(university_email="cur-admin@example.test", password="Correct-Horse-9!",
                                             ref_user_id="admin-cur", is_staff=True),
    }
    return accounts


def client(world, who):
    api = APIClient()
    if who != "anonymous":
        api.force_login(world[who])
    return api


def course_snapshot():
    with tenant_context():
        return sorted((r.id, r.updated_at, str(r.data)) for r in RefRecord.objects.filter(kind="course"))


@pytest.mark.parametrize("who", ["student", "instructor"])
def test_only_admins_reach_curriculum_endpoints(world, who):
    api = client(world, who)
    assert api.get(API).status_code == 404
    assert api.post(f"{API}/drafts", {"curriculum": sample()}, format="json").status_code == 404
    assert client(world, "anonymous").get(API).status_code in (401, 403)


def test_draft_correction_and_explicit_publication(world):
    admin = client(world, "admin")
    before = course_snapshot()
    draft = sample()
    draft["levels"][0]["terms"][0]["courses"][1]["prerequisites"] = ["GEN011"]
    created = admin.post(f"{API}/drafts", {"curriculum": draft}, format="json")
    assert created.status_code == 201
    body = created.data
    draft_id = body["draft_id"]
    assert body["revision"] == 1 and body["published_version"] is None
    assert body["blocking"] == [] and set(body["warnings"]) == {"unresolved_prerequisite", "unlinked_existing_course"}

    # Warnings need an explicit acknowledgement; blocking errors cannot be acknowledged away.
    refused = admin.post(f"{API}/drafts/{draft_id}/publish", {"revision": 1}, format="json")
    assert refused.status_code == 409 and "warnings" in refused.data["error"]["details"]
    broken = copy.deepcopy(draft)
    broken["levels"][1]["terms"][0]["courses"][0]["prerequisites"] = ["CET211"]
    revised = admin.put(f"{API}/drafts/{draft_id}", {"base_revision": 1, "curriculum": broken}, format="json")
    assert revised.status_code == 200 and revised.data["revision"] == 2 and "self_prerequisite" in revised.data["blocking"]
    refused = admin.post(f"{API}/drafts/{draft_id}/publish", {"revision": 2, "acknowledge_warnings": True}, format="json")
    assert refused.status_code == 400 and refused.data["error"]["details"]["issues"] == ["self_prerequisite"]

    # Stale corrections and moving to another major are refused.
    assert admin.put(f"{API}/drafts/{draft_id}", {"base_revision": 1, "curriculum": draft}, format="json").status_code == 409
    moved = {**draft, "majorId": "M2"}
    assert admin.put(f"{API}/drafts/{draft_id}", {"base_revision": 2, "curriculum": moved}, format="json").status_code == 400

    draft["levels"][0]["terms"][0]["courses"][0]["courseId"] = "CA"
    fixed = admin.put(f"{API}/drafts/{draft_id}", {"base_revision": 2, "curriculum": draft}, format="json")
    assert fixed.data["revision"] == 3 and fixed.data["warnings"] == ["unresolved_prerequisite"]
    stale = admin.post(f"{API}/drafts/{draft_id}/publish", {"revision": 2, "acknowledge_warnings": True}, format="json")
    assert stale.status_code == 409
    published = admin.post(f"{API}/drafts/{draft_id}/publish", {"revision": 3, "acknowledge_warnings": True}, format="json")
    assert published.status_code == 201 and published.data["version"] == 1
    assert published.data["curriculum"]["levels"][0]["terms"][0]["courses"][0]["courseId"] == "CA"
    again = admin.post(f"{API}/drafts/{draft_id}/publish", {"revision": 3, "acknowledge_warnings": True}, format="json")
    assert again.status_code == 409

    # Publishing touches no course record and keeps every revision for audit.
    assert course_snapshot() == before
    with tenant_context():
        assert [r.data.revision for r in RecordRepository().list_curriculum_drafts(draft_id=draft_id)] == [1, 2, 3]
    actions = list(AuditEvent.objects.filter(actor=world["admin"]).values_list("action", flat=True))
    assert actions.count("curriculum.draft_revised") == 2 and "curriculum.published" in actions


def test_a_new_version_never_changes_a_published_one(world):
    admin = client(world, "admin")
    first = admin.post(f"{API}/drafts", {"curriculum": sample()}, format="json").data
    admin.post(f"{API}/drafts/{first['draft_id']}/publish", {"revision": 1, "acknowledge_warnings": True}, format="json")
    changed = sample()
    changed["label"] = "2027"
    changed["levels"][1]["terms"][0]["courses"][0]["creditHours"] = 4
    second = admin.post(f"{API}/drafts", {"curriculum": changed}, format="json").data
    v2 = admin.post(f"{API}/drafts/{second['draft_id']}/publish", {"revision": 1, "acknowledge_warnings": True}, format="json")
    assert v2.data["version"] == 2
    v1 = admin.get(f"{API}/M1/versions/1").data
    assert v1["label"] == "2026" and "creditHours" not in v1["curriculum"]["levels"][1]["terms"][0]["courses"][0]
    listing = admin.get(API, {"major_id": "M1"}).data
    assert [r["version"] for r in listing["releases"]] == [1, 2]
    assert {d["published_version"] for d in listing["drafts"]} == {1, 2}
    assert admin.get(f"{API}/M1/versions/3").status_code == 404


def test_malformed_or_unknown_major_drafts_are_refused(world):
    admin = client(world, "admin")
    assert admin.post(f"{API}/drafts", {"curriculum": sample("NOPE")}, format="json").status_code == 404
    bad = sample()
    bad["levels"][0]["terms"][0]["courses"][0]["creditHours"] = -1
    response = admin.post(f"{API}/drafts", {"curriculum": bad}, format="json")
    assert response.status_code == 400 and response.data["error"]["details"] == {"curriculum": ["invalid"]}
    extra = {**sample(), "status": "published"}
    assert admin.post(f"{API}/drafts", {"curriculum": extra}, format="json").status_code == 400
    with tenant_context():
        assert RecordRepository().list_curriculum_drafts() == []


def test_curriculum_records_carry_no_learner_identifiers():
    with tenant_context(), pytest.raises(Exception, match="not allowed"):
        RecordRepository().create_curriculum_draft({**sample(), "draftId": "d", "revision": 1, "studentId": "x"})
    assert to_json  # schema helpers stay importable for the record round trip
