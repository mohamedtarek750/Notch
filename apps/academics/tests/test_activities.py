"""Academic activities (increment 1): instructor drafts and publication, policy versions, student reads, planner."""

from datetime import datetime, timedelta

import pytest
from django.conf import settings
from django.db import DatabaseError, transaction
from django.db.models import ProtectedError
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.academics.models import Activity, ActivityPolicy
from apps.accounts.models import Account, AuditEvent
from apps.accounts.services import provision_account
from apps.core.middleware import tenant_context
from apps.learning.dashboard import CAIRO
from apps.learning.tests.test_learning_page import engine_rows
from apps.reference.models import RefCourseAccess, RefMaterialVersion, RefUser
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
PASSWORD = "Correct-Horse-9!"
API = "/api/v1/courses"


@pytest.fixture
def world():
    with tenant_context():
        repo = RecordRepository()
        repo.create_faculty("F1", {"name": {"ar": "كلية", "en": "Faculty"}})
        repo.create_major("M1", {"name": {"ar": "تخصص", "en": "Major"}, "facultyId": "F1"})
        repo.create_course("CA", {"code": "CET111", "title": {"ar": "برمجة", "en": "Programming"}, "majorId": "M1"})
        repo.create_course("CB", {"code": "CET112", "title": {"ar": "هياكل", "en": "Structures"}, "majorId": "M1"})
        for ref in ("ac-student", "ac-other", "ac-inst", "ac-ta"):
            RefUser.objects.create(tenant_id="notch", id=ref, name={"ar": "س", "en": "S"})
    people = {
        "student": provision_account(email="ac-student@example.test", role="student", ref_user_id="ac-student",
                                     password=PASSWORD, courses=["CA", "CB"]),
        "other": provision_account(email="ac-other@example.test", role="student", ref_user_id="ac-other",
                                   password=PASSWORD, courses=["CB"]),
        "instructor": provision_account(email="ac-inst@example.test", role="instructor", ref_user_id="ac-inst",
                                        password=PASSWORD, courses=["CA", "CB"]),
        "ta": provision_account(email="ac-ta@example.test", role="instructor", ref_user_id="ac-ta",
                                password=PASSWORD, courses=["CA"]),
    }
    with tenant_context():
        RefCourseAccess.objects.filter(user_id="ac-inst").update(can_publish=True, can_review=True)
    return people


def client(world, who):
    api = APIClient()
    api.force_login(world[who])
    return api


def at(days, hour=12):
    """A moment `days` from today at `hour`:00 Cairo."""
    today = timezone.now().astimezone(CAIRO).date()
    return datetime.combine(today + timedelta(days=days), datetime.min.time(), tzinfo=CAIRO).replace(hour=hour)


def body(**extra):
    return {"kind": "assignment", "delivery": "file_submission", "title": {"ar": "واجب ١", "en": "Assignment 1"},
            "due_at": at(3).isoformat()} | extra


def create(api, course="CA", **extra):
    response = api.post(f"{API}/{course}/activities", body(**extra), format="json")
    assert response.status_code == 201, response.data
    return response.data


def publish(api, activity, course="CA"):
    response = api.post(f"{API}/{course}/activities/{activity['id']}/publish", {"policy_confirmed": True}, format="json")
    assert response.status_code == 200, response.data
    return response.data


def test_instructor_creates_a_draft_with_the_kind_defaults(world):
    teacher = client(world, "instructor")
    draft = create(teacher)
    assert (draft["status"], draft["policy_version"], draft["assistance_mode"], draft["assistance_scope"]) == (
        "draft", 0, "guided", "course")
    assert draft["time_limit_minutes"] is None and draft["navigation"] is None and draft["exam_type"] is None
    quiz = create(teacher, kind="quiz", delivery="online_attempt", time_limit_minutes=30)
    assert (quiz["assistance_mode"], quiz["assistance_scope"], quiz["attempt_limit"], quiz["navigation"]) == (
        "strict", "all_courses", 1, "free")
    exam = create(teacher, kind="exam", delivery="offline")
    assert (exam["exam_type"], exam["assistance_scope"]) == ("other", "course")
    assert AuditEvent.objects.filter(action="academics.activity_created", entity="activity").count() == 3


@pytest.mark.parametrize("extra, field", [
    ({"kind": "assignment", "delivery": "online_attempt"}, "delivery"),
    ({"kind": "quiz", "delivery": "file_submission"}, "delivery"),
    ({"exam_type": "midterm"}, "exam_type"),
    ({"time_limit_minutes": 30}, "time_limit_minutes"),
    ({"assistance_scope": "all_courses"}, "assistance_scope"),
    ({"opens_at": at(5).isoformat()}, "opens_at"),
    ({"closes_at": at(1).isoformat()}, "closes_at"),
    ({"kind": "quiz", "delivery": "online_attempt", "time_limit_minutes": 601}, "time_limit_minutes"),
    ({"session_key": "LEC-99"}, "session_key"),
    ({"approved_resources": [{"type": "link", "url": "http://example.test", "title": {"ar": "ر", "en": "L"}}]},
     "approved_resources"),
    ({"approved_resources": [{"type": "material", "source_key": "LEC-99"}]}, "approved_resources"),
])
def test_invalid_combinations_are_refused(world, extra, field):
    response = client(world, "instructor").post(f"{API}/CA/activities", body(**extra), format="json")
    assert response.status_code == 400 and field in response.data["error"]["details"], response.data
    with tenant_context():
        assert not Activity.objects.exists()


def test_request_fields_follow_the_d9_deny_list(world):
    teacher = client(world, "instructor")
    response = teacher.post(f"{API}/CA/activities", body(duration=30), format="json")
    assert response.status_code == 400 and response.data["error"]["code"] == "forbidden_field"
    response = teacher.post(f"{API}/CA/activities", body(unknown=1), format="json")
    assert response.status_code == 400 and response.data["error"]["code"] == "validation_error"


def test_approved_resources_and_lecture_link_must_be_course_materials(world):
    engine_rows((RefMaterialVersion, {"id": "mv-1", "course_id": "CA", "source_key": "LEC-1", "title": "Lecture 1",
                                      "role": "instructor", "hash": "h1", "created_at": timezone.now()}))
    resources = [{"type": "material", "source_key": "LEC-1"},
                 {"type": "link", "url": "https://example.test/notes", "title": {"ar": "ملاحظات", "en": "Notes"}}]
    draft = create(client(world, "instructor"), session_key="LEC-1", approved_resources=resources)
    assert draft["approved_resources"] == resources and draft["session_key"] == "LEC-1"
    # A material of another course is not a resource of this one.
    response = client(world, "instructor").post(f"{API}/CB/activities", body(session_key="LEC-1"), format="json")
    assert response.status_code == 400


def test_publication_needs_confirmation_and_can_publish_and_appends_a_policy_version(world):
    teacher = client(world, "instructor")
    draft = create(teacher)
    url = f"{API}/CA/activities/{draft['id']}"
    assert teacher.post(f"{url}/publish", {"policy_confirmed": False}, format="json").status_code == 400
    assert teacher.post(f"{url}/publish", {}, format="json").status_code == 400
    # A course instructor without can_publish may write drafts but not publish them.
    assert client(world, "ta").patch(url, {"title": {"ar": "ب", "en": "B"}}, format="json").status_code == 200
    assert client(world, "ta").post(f"{url}/publish", {"policy_confirmed": True}, format="json").status_code == 404
    published = publish(teacher, draft)
    assert (published["status"], published["policy_version"]) == ("published", 1)
    assert published["published_at"] is not None
    assert teacher.post(f"{url}/publish", {"policy_confirmed": True}, format="json").status_code == 409
    with tenant_context():
        [policy] = ActivityPolicy.objects.filter(activity_id=draft["id"])
    assert policy.version == 1 and policy.snapshot["assistance_mode"] == "guided"
    assert policy.snapshot["due_at"] == published["due_at"] and set(policy.snapshot) == {
        "assistance_mode", "assistance_scope", "time_limit_minutes", "attempt_limit", "navigation",
        "approved_resources", "answer_release", "opens_at", "due_at", "closes_at", "allow_resubmission"}
    assert AuditEvent.objects.filter(action="academics.policy_published", entity_id=draft["id"]).count() == 1


def test_a_draft_without_a_due_time_cannot_be_published(world):
    teacher = client(world, "instructor")
    draft = create(teacher, due_at=None)
    response = teacher.post(f"{API}/CA/activities/{draft['id']}/publish", {"policy_confirmed": True}, format="json")
    assert response.status_code == 400 and "due_at" in response.data["error"]["details"]


def test_policy_changes_on_a_published_activity_are_confirmed_and_versioned(world):
    teacher = client(world, "instructor")
    activity = publish(teacher, create(teacher))
    url = f"{API}/CA/activities/{activity['id']}"
    # Content edits are not policy: no confirmation, no new version.
    edited = teacher.patch(url, {"title": {"ar": "واجب", "en": "Homework"}}, format="json").data
    assert (edited["title"]["en"], edited["policy_version"]) == ("Homework", 1)
    extended = {"closes_at": at(5).isoformat()}
    response = teacher.patch(url, extended, format="json")
    assert response.status_code == 409 and response.data["error"]["code"] == "policy_confirmation_required"
    changed = teacher.patch(url, extended | {"policy_confirmed": True}, format="json").data
    assert changed["policy_version"] == 2 and changed["closes_at"] is not None
    response = teacher.patch(url, {"kind": "practical"}, format="json")
    assert response.status_code == 409 and response.data["error"]["code"] == "published_locked"
    with tenant_context():
        versions = list(ActivityPolicy.objects.filter(activity_id=activity["id"]).order_by("version"))
    assert [v.version for v in versions] == [1, 2]
    assert versions[0].snapshot["closes_at"] is None and versions[1].snapshot["closes_at"] == changed["closes_at"]


def test_unpublish_and_archive_follow_the_lifecycle(world):
    teacher = client(world, "instructor")
    activity = publish(teacher, create(teacher))
    url = f"{API}/CA/activities/{activity['id']}"
    assert teacher.post(f"{url}/unpublish", format="json").data["status"] == "draft"
    assert teacher.post(f"{url}/unpublish", format="json").status_code == 409
    republished = publish(teacher, activity)
    assert republished["policy_version"] == 2
    assert teacher.post(f"{url}/archive", format="json").data["status"] == "archived"
    assert teacher.patch(url, {"title": {"ar": "ب", "en": "B"}}, format="json").status_code == 409
    assert teacher.post(f"{url}/publish", {"policy_confirmed": True}, format="json").status_code == 409
    draft = create(teacher)
    assert teacher.post(f"{API}/CA/activities/{draft['id']}/archive", format="json").data["status"] == "archived"


def test_policy_versions_are_append_only(world):
    teacher = client(world, "instructor")
    publish(teacher, create(teacher))
    with tenant_context():
        with pytest.raises(TypeError):
            ActivityPolicy.objects.all().update(version=9)
        with pytest.raises(TypeError):
            ActivityPolicy.objects.all().delete()
        with pytest.raises(DatabaseError), transaction.atomic():
            ActivityPolicy.objects.all()._raw_delete(ActivityPolicy.objects.db)
        assert ActivityPolicy.objects.get().version == 1


def test_rows_are_isolated_by_tenant(world):
    teacher = client(world, "instructor")
    create(teacher)
    home = settings.NOTCH_TENANT_ID
    with tenant_context():
        assert Activity.objects.count() == 1
    with override_settings(NOTCH_TENANT_ID="other-tenant"), tenant_context():
        assert Activity.objects.count() == 0
        with pytest.raises(DatabaseError), transaction.atomic():
            Activity.objects.create(tenant_id=home, course_id="CA", kind="assignment",
                                    delivery="offline", title_ar="ا", title_en="A", assistance_mode="guided",
                                    created_by=world["instructor"])


def test_students_see_published_activities_of_their_courses_only(world):
    teacher = client(world, "instructor")
    draft = create(teacher, title={"ar": "مسودة", "en": "Draft"})
    published = publish(teacher, create(teacher, instructions={"ar": "اقرأ", "en": "Read"}))
    student = client(world, "student")
    items = student.get(f"{API}/CA/activities").data["items"]
    assert [item["id"] for item in items] == [published["id"]]
    assert "status" not in items[0] and "instructions" not in items[0] and items[0]["availability"] == "open"
    detail = student.get(f"{API}/CA/activities/{published['id']}").data
    assert detail["instructions"] == {"ar": "اقرأ", "en": "Read"} and "policy_version" not in detail
    assert student.get(f"{API}/CA/activities/{draft['id']}").status_code == 404
    # Not enrolled in CA: the course and its activities do not exist for this student.
    other = client(world, "other")
    assert other.get(f"{API}/CA/activities").status_code == 404
    assert other.get(f"{API}/CA/activities/{published['id']}").status_code == 404
    # Students cannot write.
    assert student.post(f"{API}/CA/activities", body(), format="json").status_code == 404
    assert student.patch(f"{API}/CA/activities/{published['id']}", {"title": {"ar": "ب", "en": "B"}},
                         format="json").status_code == 404
    assert APIClient().get(f"{API}/CA/activities").status_code in (401, 403)
    # The instructor list includes drafts; filters narrow it.
    assert len(teacher.get(f"{API}/CA/activities").data["items"]) == 2
    assert [i["id"] for i in teacher.get(f"{API}/CA/activities", {"status": "draft"}).data["items"]] == [draft["id"]]


def test_revoked_access_hides_the_course_and_unknown_ids_are_404(world):
    publish(client(world, "instructor"), create(client(world, "instructor")))
    student = client(world, "student")
    assert student.get(f"{API}/CA/activities/not-a-uuid").status_code == 404
    with tenant_context():
        RefCourseAccess.objects.filter(user_id="ac-student", course_id="CA").update(active=False)
    assert student.get(f"{API}/CA/activities").status_code == 404
    assert student.get("/api/v1/me/planner").data["items"] == []


def test_availability_and_late_window_are_derived_from_dates(world):
    teacher = client(world, "instructor")
    upcoming = publish(teacher, create(teacher, opens_at=at(1).isoformat(), due_at=at(4).isoformat()))
    late = publish(teacher, create(teacher, due_at=at(-1).isoformat(), closes_at=at(2).isoformat()))
    closed = publish(teacher, create(teacher, due_at=at(-2).isoformat()))
    items = {i["id"]: i for i in client(world, "student").get(f"{API}/CA/activities").data["items"]}
    assert items[upcoming["id"]]["availability"] == "upcoming"
    assert (items[late["id"]]["availability"], items[late["id"]]["late_until"]) == ("late", late["closes_at"])
    assert (items[closed["id"]]["availability"], items[closed["id"]]["late_until"]) == ("closed", None)
    assert items[closed["id"]]["closes_at"] == closed["due_at"]


def test_planner_orders_late_work_first_and_buckets_days_in_cairo(world):
    teacher = client(world, "instructor")
    soon = publish(teacher, create(teacher, due_at=at(1).isoformat()))
    later = publish(teacher, create(teacher, course="CB", due_at=at(6).isoformat()), course="CB")
    late = publish(teacher, create(teacher, due_at=at(-1).isoformat(), closes_at=at(3).isoformat()))
    exam = publish(teacher, create(teacher, kind="exam", delivery="offline", exam_type="midterm",
                                   due_at=at(2, hour=9).isoformat()))
    gone = publish(teacher, create(teacher, due_at=at(-3).isoformat()))
    create(teacher, due_at=at(2).isoformat())  # a draft never reaches the planner
    student = client(world, "student")
    data = student.get("/api/v1/me/planner").data
    assert (data["timezone"], data["week_start"]) == ("Africa/Cairo", "saturday")
    assert [i["id"] for i in data["items"]] == [late["id"], soon["id"], exam["id"], later["id"], gone["id"]]
    by_id = {i["id"]: i for i in data["items"]}
    assert by_id[later["id"]]["course"] == {"id": "CB", "title": {"ar": "هياكل", "en": "Structures"}}
    assert by_id[exam["id"]]["actionable"] is False and by_id[late["id"]]["actionable"] is True
    attention = student.get("/api/v1/me/planner", {"view": "attention", "limit": 2}).data["items"]
    assert [i["id"] for i in attention] == [late["id"], soon["id"]]
    # Day windows are Cairo calendar days: 00:30 Cairo tomorrow is tomorrow, not today in UTC.
    edge = publish(teacher, create(teacher, due_at=at(1, hour=0).replace(minute=30).isoformat()))
    tomorrow = (timezone.now().astimezone(CAIRO).date() + timedelta(days=1)).isoformat()
    window = student.get("/api/v1/me/planner", {"from": tomorrow, "to": tomorrow}).data["items"]
    assert {i["id"] for i in window} == {edge["id"], soon["id"]}
    only_cb = student.get("/api/v1/me/planner", {"course_id": "CB"}).data["items"]
    assert [i["id"] for i in only_cb] == [later["id"]]


def test_planner_scope_and_query_validation(world):
    student = client(world, "student")
    assert student.get("/api/v1/me/planner", {"course_id": "NOPE"}).status_code == 404
    assert student.get("/api/v1/me/planner", {"unknown": "1"}).status_code == 400
    assert student.get("/api/v1/me/planner", {"from": "2026-12-10", "to": "2026-12-01"}).status_code == 400
    assert student.get("/api/v1/me/planner", {"from": "2026-01-01", "to": "2027-06-01"}).status_code == 400
    assert client(world, "instructor").get("/api/v1/me/planner").status_code == 404
    assert APIClient().get("/api/v1/me/planner").status_code in (401, 403)
    # Another student's courses never leak into this planner.
    teacher = client(world, "instructor")
    publish(teacher, create(teacher, course="CB"), course="CB")
    publish(teacher, create(teacher))
    other = client(world, "other").get("/api/v1/me/planner").data["items"]
    assert {i["course"]["id"] for i in other} == {"CB"}


def test_activities_are_official_records_not_learning_data(world):
    """No consent is needed and the account is protected while it authored activities."""
    teacher = client(world, "instructor")
    publish(teacher, create(teacher))
    student = client(world, "student")
    assert student.get("/api/v1/me/planner").data["items"]  # no consent was given
    with pytest.raises(ProtectedError), transaction.atomic():
        Account.objects.filter(pk=world["instructor"].pk).delete()
