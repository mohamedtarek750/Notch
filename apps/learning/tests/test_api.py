import pytest
from django.conf import settings
from rest_framework.test import APIClient

from apps.accounts.models import Account
from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db


@pytest.fixture
def student(settings, request):
    settings.ALLOWED_HOSTS = ["testserver"]
    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        ref_id = "learn-" + request.node.name[:100]
        RefUser.objects.create(tenant_id=tenant, id=ref_id, name={})
        RefMembership.objects.create(tenant_id=tenant, user_id=ref_id, role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id=ref_id, course_id="L06", access_role="student", active=True)
        repo = RecordRepository()
        if repo.get_course("L06") is None:
            repo.create_course("L06", {"code": "L06", "title": {"ar": "Course", "en": "Course"}})
    account = Account.objects.create_user(university_email="learn@example.test", ref_user_id=ref_id)
    client = APIClient()
    client.force_authenticate(account)
    return client


def test_graph_requires_access_and_published_release(student):
    response = student.get("/api/v1/courses/L06/graph")
    assert response.status_code == 409
    assert response.data["error"]["code"] == "not_published"
    assert student.get("/api/v1/courses/other/graph").status_code == 404


def test_graph_returns_only_published_graph(student):
    with tenant_context():
        RecordRepository().create_graph_release("L06", "release:1", {
            "graph": {"concepts": [{"id": "c1", "label": {"ar": "Concept", "en": "Concept"}, "evidenceIds": []}], "edges": []},
            "publishedAt": "2026-11-30T00:00:00Z",
        })
    response = student.get("/api/v1/courses/L06/graph")
    assert response.status_code == 200
    assert response.data["release_id"] == "release:1"
    assert response.data["concepts"] == [{"id": "c1", "label": {"ar": "Concept", "en": "Concept"}, "evidence_ids": []}]
    assert response.data["edges"] == []


def seed_learning(student):
    from apps.accounts.services import accept_consent

    accept_consent(student.handler._force_user, "L06", settings.CONSENT_VERSION)
    with tenant_context():
        repo = RecordRepository()
        if repo.list_objectives("L06"):
            return
        repo.create_objective("L06", "obj:1", {"objectiveId": "obj:1", "title": {"ar": "Objective", "en": "Objective"}, "conceptId": "c1"})
        repo.create_graph_release("L06", "release:1", {"graph": {"concepts": [{"id": "c1", "label": {"ar": "Concept", "en": "Concept"}, "evidenceIds": []}], "edges": []}, "publishedAt": "2026-11-30T00:00:00Z"})
        for item_id, approved in (("item:1", True), ("item:hidden", False)):
            repo.create_item("L06", item_id, {"kind": "choice", "difficulty": "easy", "stem": {"ar": "Prompt", "en": "Prompt"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}, {"id": "b", "label": {"ar": "B", "en": "B"}}], "key": "a", "feedback": {"ar": "Feedback", "en": "Feedback"}, "rubric": {"ar": "Rubric", "en": "Rubric"}, "evidenceIds": ["e1"], "objectiveId": "obj:1", "familyId": "family:1", "approved": approved, "hints": [{"ar": "Hint", "en": "Hint"}]})


def test_practice_attempt_idempotency_and_privacy(student):
    from apps.learning.models import Delivery, InteractionEvent, MasterySnapshot

    seed_learning(student)
    response = student.post("/api/v1/courses/L06/practice/next", {}, format="json")
    assert response.status_code == 200
    item = response.data
    assert item["item_id"] == "item:1"
    assert not {"key", "feedback", "is_correct", "hints"} & item.keys()
    data = {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}
    result = student.post("/api/v1/courses/L06/attempts", data, format="json")
    assert result.status_code == 200
    assert result.data["is_correct"] is True and result.data["duplicate"] is False
    repeat = student.post("/api/v1/courses/L06/attempts", data, format="json")
    assert repeat.status_code == 200 and repeat.data["duplicate"] is True
    assert repeat.data["event_id"] == result.data["event_id"]
    assert (Delivery.objects.count(), InteractionEvent.objects.count(), MasterySnapshot.objects.count()) == (1, 1, 1)
    assert student.post("/api/v1/courses/L06/attempts", {**data, "answer": "x"}, format="json").data["error"]["code"] == "forbidden_field"
    assert student.post("/api/v1/courses/L06/attempts", {**data, "selected_option_id": "b"}, format="json").data["error"]["code"] == "sequence_conflict"


def test_hint_sets_assisted_and_consent_is_required(student):
    assert student.post("/api/v1/courses/L06/hints", {"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 1}, format="json").status_code == 409
    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    hint = {"delivery_id": item["delivery_id"], "client_sequence": 1}
    response = student.post("/api/v1/courses/L06/hints", hint, format="json")
    assert response.status_code == 200
    from apps.learning.models import Delivery, InteractionEvent
    assert Delivery.objects.get(pk=item["delivery_id"]).assisted
    assert InteractionEvent.objects.get().event_type == "hint_requested"
    assert student.post("/api/v1/courses/L06/hints", hint, format="json").data["duplicate"] is True


def test_path_uses_published_graph_and_does_not_disclose_keys(student):
    seed_learning(student)
    response = student.get("/api/v1/courses/L06/path")
    assert response.status_code == 200
    assert response.data["next"]["next_objective_id"] == "obj:1"
    assert response.data["objectives"][0]["objective"]["id"] == "obj:1"
    assert "key" not in str(response.data)


def test_assisted_answers_do_not_increase_mastery(student):
    from apps.learning.models import MasterySnapshot

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/hints", {"delivery_id": item["delivery_id"], "client_sequence": 1}, format="json")
    result = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 2, "selected_option_id": "a"}, format="json")
    assert result.status_code == 200
    assert MasterySnapshot.objects.get().mastery == 0.2


def test_hint_duplicate_returns_original_result(student):
    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    payload = {"delivery_id": item["delivery_id"], "client_sequence": 1}
    first = student.post("/api/v1/courses/L06/hints", payload, format="json").data
    duplicate = student.post("/api/v1/courses/L06/hints", payload, format="json").data
    assert duplicate["hint"] == first["hint"]
    assert duplicate["hint_level"] == first["hint_level"]


def test_events_are_attached_to_open_learning_session(student):
    from apps.learning.models import InteractionEvent

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/hints", {"delivery_id": item["delivery_id"], "client_sequence": 1}, format="json")
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 2, "selected_option_id": "a"}, format="json")
    events = list(InteractionEvent.objects.order_by("client_sequence"))
    assert events[0].session_id and events[0].session_id == events[1].session_id


def test_instructor_can_read_taught_course_graph(student):
    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        RefUser.objects.create(tenant_id=tenant, id="learn-instructor", name={})
        RefMembership.objects.create(tenant_id=tenant, user_id="learn-instructor", role="instructor", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id="learn-instructor", course_id="L06", access_role="instructor", active=True)
        RecordRepository().create_graph_release("L06", "release:1", {"graph": {"concepts": [{"id": "c1", "label": {"ar": "Concept", "en": "Concept"}, "evidenceIds": []}], "edges": []}, "publishedAt": "2026-11-30T00:00:00Z"})
    instructor = Account.objects.create_user(university_email="instructor@example.test", ref_user_id="learn-instructor")
    client = APIClient()
    client.force_authenticate(instructor)
    assert client.get("/api/v1/courses/L06/graph").status_code == 200


def test_practice_does_not_serve_already_answered_family(student):
    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    assert student.post("/api/v1/courses/L06/practice/next", {}, format="json").status_code == 404


def test_attempt_extra_fields_use_openapi_forbidden_field(student):
    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a", "extra": 1}, format="json")
    assert response.status_code == 400
    assert response.data["error"]["code"] == "forbidden_field"


def test_posttest_attempt_is_excluded_from_mastery(student):
    from apps.accounts.models import Learner
    from apps.learning.models import Delivery, MasterySnapshot

    seed_learning(student)
    learner = Learner.objects.get(account=student.handler._force_user, course_id="L06")
    delivery = Delivery.objects.create(learner=learner, item_id="item:1", item_digest="a" * 64, key_ref="a", choice_ids=["a", "b"], family_id="family:1", objective_id="obj:1", difficulty="easy", context="posttest")
    response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": str(delivery.pk), "client_sequence": 1, "selected_option_id": "a", "context": "posttest"}, format="json")
    assert response.status_code == 200
    assert not MasterySnapshot.objects.exists()


def test_me_data_erases_through_registered_hook(student):
    from apps.accounts.models import ConsentRecord, Learner
    from apps.learning.models import Delivery, InteractionEvent

    seed_learning(student)
    account = student.handler._force_user
    learner = Learner.objects.get(account=account, course_id="L06")
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    response = student.delete("/api/v1/me/data", {"confirm": True}, format="json")
    assert response.status_code == 204
    learner.refresh_from_db()
    assert learner.status == "erased" and learner.account_id is None
    assert ConsentRecord.objects.filter(learner=learner, status="withdrawn").exists()
    assert not Delivery.objects.filter(learner=learner).exists()
    assert not InteractionEvent.objects.filter(learner=learner).exists()


def test_unknown_option_is_a_validation_error_and_writes_nothing(student):
    from apps.learning.models import InteractionEvent

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "z"}, format="json")
    assert response.status_code == 400
    assert response.data["error"]["code"] == "validation_error"
    assert not InteractionEvent.objects.exists()


def test_practice_picks_closest_available_difficulty(student):
    seed_learning(student)
    with tenant_context():
        repo = RecordRepository()
        for item_id, difficulty in (("a-hard", "hard"), ("z-medium", "medium")):
            repo.create_item("L06", item_id, {"kind": "choice", "difficulty": difficulty, "stem": {"ar": "Prompt", "en": "Prompt"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}], "key": "a", "feedback": {"ar": "Feedback", "en": "Feedback"}, "rubric": {"ar": "Rubric", "en": "Rubric"}, "evidenceIds": ["e1"], "objectiveId": "obj:2", "familyId": item_id, "approved": True})
    response = student.post("/api/v1/courses/L06/practice/next", {"objective_id": "obj:2"}, format="json")
    assert response.status_code == 200
    assert response.data["item_id"] == "z-medium"


def test_practice_falls_back_to_fresh_item_when_routed_objective_exhausted(student):
    seed_learning(student)
    with tenant_context():
        RecordRepository().create_item("L06", "item:other", {"kind": "choice", "difficulty": "easy", "stem": {"ar": "Prompt", "en": "Prompt"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}], "key": "a", "feedback": {"ar": "Feedback", "en": "Feedback"}, "rubric": {"ar": "Rubric", "en": "Rubric"}, "evidenceIds": ["e1"], "objectiveId": "obj:2", "familyId": "family:2", "approved": True})
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    response = student.post("/api/v1/courses/L06/practice/next", {}, format="json")
    assert response.status_code == 200
    assert response.data["item_id"] == "item:other"


def test_familyless_items_use_item_id_as_family(student):
    from apps.learning.models import Delivery

    seed_learning(student)
    with tenant_context():
        RecordRepository().create_item("L06", "item:familyless", {"kind": "choice", "difficulty": "easy", "stem": {"ar": "Prompt", "en": "Prompt"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}], "key": "a", "feedback": {"ar": "Feedback", "en": "Feedback"}, "rubric": {"ar": "Rubric", "en": "Rubric"}, "evidenceIds": ["e1"], "objectiveId": "obj:2", "approved": True})
    item = student.post("/api/v1/courses/L06/practice/next", {"objective_id": "obj:2"}, format="json").data
    assert Delivery.objects.get(pk=item["delivery_id"]).family_id == "item:familyless"


def test_delivery_stores_immutable_key_and_grades_with_it(student):
    from unittest.mock import patch

    from apps.learning.models import Delivery

    seed_learning(student)
    response = student.post("/api/v1/courses/L06/practice/next", {}, format="json")
    assert response.status_code == 200
    item = response.data
    delivery = Delivery.objects.get(pk=item["delivery_id"])
    assert len(delivery.item_digest) == 64
    assert delivery.key_ref == "a"
    assert "key_ref" not in item and "item_digest" not in item
    with tenant_context():
        record = RecordRepository().get_item("L06", "item:1")
    record.data.key = "b"
    with patch("apps.learning.api.RecordRepository.get_item", return_value=record):
        result = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    assert result.status_code == 200 and result.data["is_correct"] is True
    duplicate = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    assert duplicate.data["duplicate"] and duplicate.data["is_correct"] is True

@pytest.mark.parametrize("method,suffix,body", [
    ("get", "graph", None),
    ("get", "path", None),
    ("post", "practice/next", {}),
    ("post", "attempts", {"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 0, "unknown": True}),
    ("post", "hints", {"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 0}),
    ("get", "learning/structure", None),
    ("get", "learning/readiness?objective_id=obj:1", None),
    ("get", "learning/next", None),
    ("post", "learning/prerequisite-warnings", {}),
    ("post", "learning/explanations", {}),
])
def test_anonymous_for_every_endpoint(student, method, suffix, body):
    client = APIClient()
    response = getattr(client, method)(f"/api/v1/courses/L06/{suffix}", body, format="json")
    assert response.status_code == 401
    assert response.data["error"]["code"] == "unauthenticated"


@pytest.mark.parametrize("role,method,suffix,expected", [
    (role, method, suffix, 200 if suffix == "graph" else 404)
    for role in ("instructor", "advisor")
    for method, suffix in (("get", "graph"), ("get", "path"), ("post", "practice/next"), ("post", "attempts"), ("post", "hints"),
                           ("get", "learning/structure"), ("get", "learning/readiness?objective_id=obj:1"), ("get", "learning/next"),
                           ("post", "learning/prerequisite-warnings"), ("post", "learning/explanations"))
])
def test_instructor_and_advisor_role_matrix(student, role, method, suffix, expected):
    from apps.reference.models import RefAdvisorAssignment

    seed_learning(student)
    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        ref_id = f"matrix-{role}"
        RefUser.objects.create(tenant_id=tenant, id=ref_id, name={})
        RefMembership.objects.create(tenant_id=tenant, user_id=ref_id, role=role, active=True)
        if role == "instructor":
            RefCourseAccess.objects.create(tenant_id=tenant, user_id=ref_id, course_id="L06", access_role=role, active=True)
        else:
            RefAdvisorAssignment.objects.create(tenant_id=tenant, advisor_id=ref_id, student_id=student.handler._force_user.ref_user_id, active=True)
    account = Account.objects.create_user(university_email=f"{role}@example.test", ref_user_id=ref_id)
    client = APIClient()
    client.force_authenticate(account)
    response = getattr(client, method)(f"/api/v1/courses/L06/{suffix}", {} if method == "post" else None, format="json")
    assert response.status_code == expected

@pytest.mark.parametrize("method,suffix,body,expected", [
    ("get", "graph", None, 200),
    ("get", "path", None, 200),
    ("post", "practice/next", {}, 200),
    ("post", "attempts", {"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 0, "unknown": True}, 404),
    ("post", "hints", {"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 0}, 404),
    ("get", "learning/structure", None, 200),
    ("get", "learning/readiness?objective_id=obj:1", None, 200),
    ("get", "learning/next", None, 200),
    ("post", "learning/prerequisite-warnings", {"target_objective_id": "obj:1", "prerequisite_objective_id": "obj:1", "decision": "shown", "client_sequence": 0}, 400),
    ("post", "learning/explanations", {"job_id": "00000000-0000-0000-0000-000000000000", "objective_id": "obj:1", "style": "default", "client_sequence": 0}, 404),
])
def test_student_role_matrix_and_missing_course(student, method, suffix, body, expected):
    seed_learning(student)
    assert getattr(student, method)(f"/api/v1/courses/L06/{suffix}", body, format="json").status_code == expected
    assert getattr(student, method)(f"/api/v1/courses/not-enrolled/{suffix}", body, format="json").status_code == 404


@pytest.mark.parametrize("field", ["answer", "answer_text", "explanation_text", "elapsed_ms", "elapsedMs", "elapsed_time", "duration", "duration_ms", "email", "university_email", "name", "display_name", "display_name_ar", "display_name_en", "first_name", "last_name", "password", "learner_id", "user_id", "student_id"])
def test_forbidden_attempt_fields_never_write(student, field):
    from apps.learning.models import InteractionEvent

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    body = {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a", field: "x"}
    response = student.post("/api/v1/courses/L06/attempts", body, format="json")
    assert response.status_code == 400 and response.data["error"]["code"] == "forbidden_field"
    assert not InteractionEvent.objects.exists()


def test_changed_item_rejects_new_and_duplicate_hints_but_not_grading(student):
    from unittest.mock import patch

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    body = {"delivery_id": item["delivery_id"], "client_sequence": 1}
    first = student.post("/api/v1/courses/L06/hints", body, format="json")
    assert first.status_code == 200
    with tenant_context():
        record = RecordRepository().get_item("L06", "item:1")
    record.data.key = "b"
    with patch("apps.learning.api.RecordRepository.get_item", return_value=record):
        retry = student.post("/api/v1/courses/L06/hints", body, format="json")
        fresh = student.post("/api/v1/courses/L06/hints", {**body, "client_sequence": 2}, format="json")
        answer = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 3, "selected_option_id": "a"}, format="json")
        repeat = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 3, "selected_option_id": "a"}, format="json")
    for response in (retry, fresh):
        assert response.status_code == 409 and response.data["error"]["code"] == "conflict"
    assert answer.status_code == 200 and answer.data["is_correct"] is True
    assert repeat.data["duplicate"] and repeat.data["is_correct"] is True


def test_two_familyless_items_are_independent(student):
    from apps.learning.models import Delivery, MasterySnapshot

    seed_learning(student)
    with tenant_context():
        repo = RecordRepository()
        for ident in ("familyless:1", "familyless:2"):
            repo.create_item("L06", ident, {"kind": "choice", "difficulty": "easy", "stem": {"ar": "Prompt", "en": "Prompt"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}], "key": "a", "feedback": {"ar": "Feedback", "en": "Feedback"}, "rubric": {"ar": "Rubric", "en": "Rubric"}, "evidenceIds": ["e1"], "objectiveId": "obj:2", "approved": True})
    for sequence in (1, 2):
        item = student.post("/api/v1/courses/L06/practice/next", {"objective_id": "obj:2"}, format="json").data
        response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": sequence, "selected_option_id": "a"}, format="json")
        assert response.status_code == 200
    assert set(Delivery.objects.values_list("family_id", flat=True)) == {"familyless:1", "familyless:2"}
    snapshots = list(MasterySnapshot.objects.order_by("computed_at"))
    assert snapshots[-1].mastery > snapshots[0].mastery


@pytest.mark.django_db(transaction=True)
def test_concurrent_duplicate_attempts_use_one_event_and_snapshot(student):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    from apps.learning.models import InteractionEvent, MasterySnapshot

    seed_learning(student)
    account = student.handler._force_user
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    body = {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}
    barrier = Barrier(2)

    def submit():
        close_old_connections()
        client = APIClient()
        client.force_authenticate(account)
        try:
            barrier.wait(timeout=10)
            response = client.post("/api/v1/courses/L06/attempts", body, format="json")
            return response.status_code, dict(response.data)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(submit) for _ in range(2)]
        results = [future.result(timeout=20) for future in futures]
    assert [status for status, _ in results] == [200, 200]
    assert sorted(data["duplicate"] for _, data in results) == [False, True]
    assert len({data["event_id"] for _, data in results}) == 1
    assert InteractionEvent.objects.count() == MasterySnapshot.objects.count() == 1


def test_posttest_leaves_existing_snapshots_unchanged(student):
    from apps.accounts.models import Learner
    from apps.learning.models import Delivery, MasterySnapshot

    seed_learning(student)
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": issued["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    before = list(MasterySnapshot.objects.values_list("id", "mastery", "based_on_event_id"))
    learner = Learner.objects.get(account=student.handler._force_user, course_id="L06")
    delivery = Delivery.objects.create(learner=learner, item_id="item:1", item_digest="a" * 64, key_ref="a", choice_ids=["a", "b"], family_id="family:1", objective_id="obj:1", difficulty="easy", context="posttest")
    response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": str(delivery.pk), "client_sequence": 2, "selected_option_id": "a", "context": "posttest"}, format="json")
    assert response.status_code == 200
    assert list(MasterySnapshot.objects.values_list("id", "mastery", "based_on_event_id")) == before


def test_graph_release_without_published_timestamp_is_not_visible(student):
    with tenant_context():
        RecordRepository().create_graph_release("L06", "release:unpublished", {"graph": {"concepts": [{"id": "c1", "label": {"ar": "Concept", "en": "Concept"}, "evidenceIds": []}], "edges": []}})
    response = student.get("/api/v1/courses/L06/graph")
    assert response.status_code == 409
    assert response.data["error"]["code"] == "not_published"


def test_path_orders_prerequisite_before_dependent(student):
    seed_learning(student)
    with tenant_context():
        repo = RecordRepository()
        repo.create_objective("L06", "obj:2", {"objectiveId": "obj:2", "title": {"ar": "Dependent", "en": "Dependent"}, "conceptId": "c2"})
        repo.create_graph_release("L06", "release:2", {"graph": {"concepts": [{"id": "c1", "label": {"ar": "First", "en": "First"}, "evidenceIds": []}, {"id": "c2", "label": {"ar": "Second", "en": "Second"}, "evidenceIds": []}], "edges": [{"from": "c1", "to": "c2", "type": "prerequisite", "reason": {"ar": "Reason", "en": "Reason"}, "evidenceIds": []}]}, "publishedAt": "2026-11-30T00:00:01Z"})
    response = student.get("/api/v1/courses/L06/path")
    assert response.status_code == 200
    objectives = response.data["objectives"]
    assert [row["objective"]["id"] for row in objectives] == ["obj:1", "obj:2"]
    assert all("unlocked" not in row for row in objectives)  # nothing is locked; the route only orders
    assert response.data["next"]["next_objective_id"] == "obj:1"

@pytest.mark.parametrize("endpoint", ["hints", "practice/next"])
@pytest.mark.parametrize("field", ["answer", "explanation", "elapsed_ms", "email", "name"])
def test_privacy_keys_forbidden_on_other_learning_writes(student, endpoint, field):
    seed_learning(student)
    body = {field: "x"}
    if endpoint == "hints":
        body.update({"delivery_id": "00000000-0000-0000-0000-000000000000", "client_sequence": 1})
    response = student.post(f"/api/v1/courses/L06/{endpoint}", body, format="json")
    assert response.status_code == 400 and response.data["error"]["code"] == "forbidden_field"


def test_latest_graph_skips_unpublished_release(student):
    seed_learning(student)
    with tenant_context():
        RecordRepository().create_graph_release("L06", "release:unpublished", {"graph": {"concepts": [{"id": "hidden", "label": {"ar": "Hidden", "en": "Hidden"}, "evidenceIds": []}], "edges": []}})
    response = student.get("/api/v1/courses/L06/graph")
    assert response.status_code == 200
    assert response.data["release_id"] == "release:1"


def test_stored_key_grades_even_if_current_item_drops_the_option(student):
    from unittest.mock import patch

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    with tenant_context():
        record = RecordRepository().get_item("L06", "item:1")
    record.data.options = [option for option in record.data.options if option.id != "a"]
    record.data.key = "b"
    with patch("apps.learning.api.RecordRepository.get_item", return_value=record):
        response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "a"}, format="json")
    assert response.status_code == 200 and response.data["is_correct"] is True


@pytest.mark.parametrize("change,selection,expected_status,correct", [
    ("remove_wrong", "b", 200, False),
    ("add_option", "c", 400, None),
    ("change_key", "a", 200, True),
])
def test_answer_uses_delivered_choices_when_item_changes(student, change, selection, expected_status, correct):
    from unittest.mock import patch

    from apps.reference.schemas import Bilingual, ItemOption

    seed_learning(student)
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    with tenant_context():
        record = RecordRepository().get_item("L06", "item:1")
    if change == "remove_wrong":
        record.data.options = [o for o in record.data.options if o.id != "b"]
    elif change == "add_option":
        record.data.options.append(ItemOption(id="c", label=Bilingual(ar="C", en="C")))
    else:
        record.data.key = "b"
    with patch("apps.learning.api.RecordRepository.get_item", return_value=record):
        response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": issued["delivery_id"], "client_sequence": 1, "selected_option_id": selection}, format="json")
    assert response.status_code == expected_status
    if correct is not None:
        assert response.data["is_correct"] is correct


def test_legacy_delivery_without_choices_fails_closed(student):
    from apps.accounts.models import Learner
    from apps.learning.models import Delivery, InteractionEvent

    seed_learning(student)
    learner = Learner.objects.get(account=student.handler._force_user, course_id="L06")
    delivery = Delivery.objects.create(learner=learner, item_id="item:1", item_digest="a" * 64, key_ref="a", objective_id="obj:1", difficulty="easy", context="practice")
    response = student.post("/api/v1/courses/L06/attempts", {"delivery_id": str(delivery.pk), "client_sequence": 1, "selected_option_id": "a"}, format="json")
    assert response.status_code == 503 and response.data["error"]["code"] == "service_unavailable"
    assert not InteractionEvent.objects.exists()


def test_wrong_answer_cannot_be_assisted_after_submission(student):
    from apps.learning.models import Delivery, InteractionEvent, MasterySnapshot

    seed_learning(student)
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    attempt = student.post("/api/v1/courses/L06/attempts", {"delivery_id": issued["delivery_id"], "client_sequence": 1, "selected_option_id": "b"}, format="json")
    assert attempt.status_code == 200 and not attempt.data["is_correct"]
    before = student.get("/api/v1/courses/L06/path").data["objectives"][0]["mastery"]
    hint = student.post("/api/v1/courses/L06/hints", {"delivery_id": issued["delivery_id"], "client_sequence": 2}, format="json")
    assert hint.status_code == 409 and hint.data["error"]["code"] == "conflict"
    assert not Delivery.objects.get(pk=issued["delivery_id"]).assisted
    assert student.get("/api/v1/courses/L06/path").data["objectives"][0]["mastery"] == before
    assert InteractionEvent.objects.count() == MasterySnapshot.objects.count() == 1


def test_assistance_is_frozen_at_answer(student):
    from apps.learning.models import Delivery

    seed_learning(student)
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": issued["delivery_id"], "client_sequence": 1, "selected_option_id": "b"}, format="json")
    before = student.get("/api/v1/courses/L06/path").data["objectives"][0]["mastery"]
    Delivery.objects.filter(pk=issued["delivery_id"]).update(assisted=True)
    assert student.get("/api/v1/courses/L06/path").data["objectives"][0]["mastery"] == before


def test_different_sequence_cannot_answer_same_delivery_twice(student):
    from apps.learning.models import InteractionEvent, MasterySnapshot

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    body = {"delivery_id": item["delivery_id"], "client_sequence": 1, "selected_option_id": "b"}
    first = student.post("/api/v1/courses/L06/attempts", body, format="json")
    retry = student.post("/api/v1/courses/L06/attempts", body, format="json")
    second = student.post("/api/v1/courses/L06/attempts", {**body, "client_sequence": 2, "selected_option_id": "a"}, format="json")
    assert first.status_code == 200 and retry.data["duplicate"]
    assert second.status_code == 409 and second.data["error"]["code"] == "conflict"
    assert InteractionEvent.objects.count() == MasterySnapshot.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_competing_answer_sequences_on_one_delivery_serialize(student):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    from apps.learning.models import InteractionEvent, MasterySnapshot

    seed_learning(student)
    account = student.handler._force_user
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    barrier = Barrier(2)

    def submit(sequence):
        close_old_connections()
        client = APIClient()
        client.force_authenticate(account)
        try:
            barrier.wait(timeout=10)
            result = client.post("/api/v1/courses/L06/attempts", {"delivery_id": issued["delivery_id"], "client_sequence": sequence, "selected_option_id": "a"}, format="json")
            return result.status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = [future.result(timeout=20) for future in [pool.submit(submit, 1), pool.submit(submit, 2)]]
    assert sorted(statuses) == [200, 409]
    assert InteractionEvent.objects.count() == MasterySnapshot.objects.count() == 1


def test_d28_deferred_path_signals_are_empty(student):
    from unittest.mock import patch

    from apps.learning.domain.path import learning_path

    seed_learning(student)
    with patch("apps.learning.api.learning_path", wraps=learning_path) as spy:
        response = student.get("/api/v1/courses/L06/path")
    assert response.status_code == 200
    assert spy.call_args.args[-2:] == ({}, {})


def test_delivery_choice_ids_are_item_structure_not_learner_input(student):
    from apps.learning.models import Delivery

    seed_learning(student)
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    delivery = Delivery.objects.get(pk=issued["delivery_id"])
    assert delivery.choice_ids == [option["id"] for option in issued["options"]]
    assert "choice_ids" not in issued
    assert all(isinstance(choice, str) and len(choice) <= 16 for choice in delivery.choice_ids)


@pytest.mark.django_db(transaction=True)
def test_concurrent_hint_and_answer_never_change_assistance_after_answer(student):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    from apps.learning.models import Delivery, InteractionEvent

    seed_learning(student)
    account = student.handler._force_user
    issued = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    barrier = Barrier(2)

    def submit(is_hint):
        close_old_connections()
        client = APIClient()
        client.force_authenticate(account)
        body = {"delivery_id": issued["delivery_id"], "client_sequence": 1 if is_hint else 2}
        if not is_hint:
            body["selected_option_id"] = "b"
        try:
            barrier.wait(timeout=10)
            response = client.post("/api/v1/courses/L06/hints" if is_hint else "/api/v1/courses/L06/attempts", body, format="json")
            return response.status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        hint, answer = [future.result(timeout=20) for future in [pool.submit(submit, True), pool.submit(submit, False)]]
    assert answer == 200 and hint in (200, 409)
    event = InteractionEvent.objects.get(event_type="answer_submitted")
    delivery = Delivery.objects.get(pk=issued["delivery_id"])
    assert event.assisted_at_submission == delivery.assisted == (hint == 200)


def test_existing_hint_replay_after_answer_is_read_only(student):
    from apps.learning.models import Delivery, InteractionEvent

    seed_learning(student)
    item = student.post("/api/v1/courses/L06/practice/next", {}, format="json").data
    hint_body = {"delivery_id": item["delivery_id"], "client_sequence": 1}
    initial = student.post("/api/v1/courses/L06/hints", hint_body, format="json")
    student.post("/api/v1/courses/L06/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 2, "selected_option_id": "b"}, format="json")
    retry = student.post("/api/v1/courses/L06/hints", hint_body, format="json")
    assert retry.status_code == 200 and retry.data["duplicate"]
    assert retry.data["event_id"] == initial.data["event_id"]
    assert Delivery.objects.get(pk=item["delivery_id"]).hints_used == 1
    assert InteractionEvent.objects.count() == 2


def test_complete_session_is_scoped_and_closes_it(student):
    from apps.learning.models import LearningSession

    seed_learning(student)
    item = student.post('/api/v1/courses/L06/practice/next', {}, format='json').data
    student.post('/api/v1/courses/L06/attempts', {'delivery_id': item['delivery_id'], 'client_sequence': 1, 'selected_option_id': 'a'}, format='json')
    session = LearningSession.objects.get()
    response = student.post(f'/api/v1/courses/L06/sessions/{session.pk}/complete')
    assert response.status_code == 200
    session.refresh_from_db()
    assert session.ended_at is not None
    assert student.post(f'/api/v1/courses/other/sessions/{session.pk}/complete').status_code == 404


def test_research_export_requires_staff_and_flag(student, settings):
    settings.RESEARCH_EXPORT_ENABLED = True
    assert student.get('/api/v1/courses/L06/research-export').status_code == 403
    account = student.handler._force_user
    account.is_staff = True
    account.save(update_fields=['is_staff'])
    settings.RESEARCH_EXPORT_ENABLED = False
    assert student.get('/api/v1/courses/L06/research-export').status_code == 409
    settings.RESEARCH_EXPORT_ENABLED = True
    seed_learning(student)
    item = student.post('/api/v1/courses/L06/practice/next', {}, format='json').data
    student.post('/api/v1/courses/L06/attempts', {'delivery_id': item['delivery_id'], 'client_sequence': 1, 'selected_option_id': 'a'}, format='json')
    import json
    response = student.get('/api/v1/courses/L06/research-export')
    assert response.status_code == 200
    row = json.loads(response.content)
    assert set(row) == {'event_id', 'schema_version', 'event_type', 'learner_id', 'course_id', 'session_id', 'client_sequence', 'occurred_at', 'received_at', 'item_id', 'objective_id', 'is_correct', 'payload'}


def test_survey_requires_consent_and_valid_likert_values(student):
    from apps.learning.models import SurveyResponse

    answers = dict.fromkeys(['usefulness', 'trust', 'language', 'ease', 'hints', 'map', 'pace', 'recommend'], 4)
    url = '/api/v1/courses/L06/survey'
    assert student.post(url, {'answers': answers}, format='json').status_code == 409
    seed_learning(student)
    assert student.post(url, {'answers': {**answers, 'pace': 6}}, format='json').status_code == 400
    assert student.post(url, {'answers': answers}, format='json').status_code == 201
    assert SurveyResponse.objects.count() == 1
    assert student.delete('/api/v1/me/data', {'confirm': True}, format='json').status_code == 204
    assert not SurveyResponse.objects.exists()


def test_exam_plan_round_trip_and_is_erased(student):
    from apps.learning.models import ExamPlan

    seed_learning(student)
    url = '/api/v1/courses/L06/exam-plan'
    plan = {'name': 'Final', 'date': '2027-06-01', 'concepts': [{'concept_id': 'c1', 'weight': 3}]}
    assert student.get(url).status_code == 404
    response = student.put(url, plan, format='json')
    assert response.status_code == 200 and response.data == plan
    assert student.get(url).data == plan
    assert student.put(url, {**plan, 'concepts': [{'concept_id': 'c1', 'weight': 6}]}, format='json').status_code == 400
    assert student.delete('/api/v1/me/data', {'confirm': True}, format='json').status_code == 204
    assert not ExamPlan.objects.exists()


def test_progress_practice_and_mock_use_their_published_banks(student):
    seed_learning(student)
    base = "/api/v1/courses/L06"
    def label(value):
        return {"ar": value, "en": value}
    with tenant_context():
        repo = RecordRepository()
        repo.create_graph_release("L06", "bank-student-release", {
            "graph": {"concepts": [
                {"id": cid, "label": label(cid), "evidenceIds": []} for cid in ("c1", "exam-only", "no-questions")
            ], "edges": []},
            "publishedAt": "2026-12-01T00:00:00Z",
        })
    empty = student.get(f"{base}/readiness").data
    assert empty["readiness"] is None and empty["planned_questions"] == 0
    assert student.post(f"{base}/mock-exams/exam-preparation/start").status_code == 404

    with tenant_context():
        repo.create_item("L06", "exam:one", {
            "kind": "choice", "bank": "exam", "difficulty": "easy", "stem": label("Exam prompt"),
            "options": [{"id": key, "label": label(value)} for key, value in [("option-a", "One"), ("option-b", "Two")]],
            "key": "option-b", "feedback": label("Exam feedback"), "rubric": label("Rubric"),
            "evidenceIds": ["e1"], "objectiveId": "c:exam-only", "conceptId": "exam-only", "approved": True,
        })
    path = student.get(f"{base}/path").data
    assert path["has_practice_questions"]
    assert path["next"]["next_objective_id"] == "obj:1"
    assert {row["id"] for row in path["unavailable_concepts"]} == {"exam-only", "no-questions"}
    assert not path["objectives"][0]["assessed"]

    practice = student.post(f"{base}/practice/next", {}, format="json").data
    assert practice["item_id"] == "item:1"
    assert not {"key", "feedback", "correct_option_id", "mastery"} & practice.keys()
    hint = student.post(f"{base}/hints", {"delivery_id": practice["delivery_id"], "client_sequence": 1}, format="json").data
    assert hint["hint"] == label("Hint") and "correct_option_id" not in hint
    # An unused delivery supplies the independent answer for mastery.
    delivery = student.post(f"{base}/practice/next", {}, format="json").data["delivery_id"]
    answer = {"delivery_id": delivery, "client_sequence": 2, "selected_option_id": "a"}
    response = student.post(f"{base}/attempts", answer, format="json").data
    assert response["feedback"] == label("Feedback") and response["correct_option_id"] == "a"
    assert response["mastery"] > 0.2
    assert student.post(f"{base}/attempts", answer, format="json").data == {**response, "duplicate": True}
    path = student.get(f"{base}/path").data
    assert path["objectives"][0]["assessed"] and path["objectives"][0]["mastery"] == response["mastery"]
    assert "next" not in path

    assert student.put(f"{base}/exam-plan", {"name": "Final", "date": "2027-06-01", "concepts": [
        {"concept_id": "exam-only", "weight": 2}, {"concept_id": "no-questions", "weight": 1},
    ]}, format="json").status_code == 200
    ready = student.get(f"{base}/readiness").data
    assert ready["readiness"] is None and ready["covered_weight"] == 2 and ready["total_weight"] == 3
    mock = f"{base}/mock-exams/{ready['exam_id']}"
    item, = student.post(f"{mock}/start").data
    assert item["item_id"] == "exam:one"
    assert not {"key", "feedback", "correct_option_id", "mastery"} & item.keys()
    assert student.post(f"{base}/hints", {"delivery_id": item["delivery_id"], "client_sequence": 3}, format="json").status_code == 404
    result = student.post(f"{base}/attempts", {
        "delivery_id": item["delivery_id"], "client_sequence": 4,
        "context": "mock", "selected_option_id": item["options"][1]["id"],
    }, format="json").data
    assert set(result) == {"event_id", "duplicate"}
    resumed, = student.post(f"{mock}/start").data
    assert resumed["delivery_id"] == item["delivery_id"] and resumed["answered"]
    assert student.get(f"{base}/readiness").data["readiness"] is None
    finished = student.post(f"{mock}/finish", {}, format="json").data
    assert finished["score"] == 1 and finished["readiness"] == 1
    ready = student.get(f"{base}/readiness").data
    assert ready["readiness"] == 1 and ready["assessed_weight"] == 2
    assert {row["concept_id"]: row["score"] for row in ready["by_concept"]} == {"exam-only": 1, "no-questions": None}


def test_progress_explains_a_published_course_without_practice_questions(student):
    from apps.accounts.services import accept_consent

    accept_consent(student.handler._force_user, "L06", settings.CONSENT_VERSION)
    with tenant_context():
        RecordRepository().create_graph_release("L06", "bank-empty-release", {
            "graph": {"concepts": [{"id": "unavailable", "label": {"ar": "مفهوم", "en": "Concept"}, "evidenceIds": []}], "edges": []},
            "publishedAt": "2026-12-01T00:00:00Z",
        })
    response = student.get("/api/v1/courses/L06/path")
    assert response.status_code == 200
    assert response.data["objectives"] == []
    assert response.data["has_practice_questions"] is False
    assert [row["id"] for row in response.data["unavailable_concepts"]] == ["unavailable"]
    assert "next" not in response.data


def _release_with_imported_concept():
    RecordRepository().create_graph_release("L06", "release:origin", {"graph": {"concepts": [
        {"id": "own", "label": {"ar": "Own", "en": "Own"}, "evidenceIds": [], "scope": "course"},
        {"id": "borrowed", "label": {"ar": "Borrowed", "en": "Borrowed"}, "evidenceIds": [], "scope": "foundation", "importedFrom": "MATH"},
        {"id": "plain", "label": {"ar": "Plain", "en": "Plain"}, "evidenceIds": []},
    ], "edges": []}, "publishedAt": "2026-11-30T00:00:00Z"})


def test_graph_tells_instructors_where_each_concept_comes_from(student):
    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        RefUser.objects.create(tenant_id=tenant, id="learn-origin-instructor", name={})
        RefMembership.objects.create(tenant_id=tenant, user_id="learn-origin-instructor", role="instructor", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id="learn-origin-instructor", course_id="L06", access_role="instructor", active=True)
        _release_with_imported_concept()
    instructor = Account.objects.create_user(university_email="origin@example.test", ref_user_id="learn-origin-instructor")
    client = APIClient()
    client.force_authenticate(instructor)
    concepts = {c["id"]: c for c in client.get("/api/v1/courses/L06/graph").json()["concepts"]}
    assert concepts["own"]["scope"] == "course" and "imported_from" not in concepts["own"]
    assert concepts["borrowed"]["scope"] == "foundation" and concepts["borrowed"]["imported_from"] == "MATH"
    assert "scope" not in concepts["plain"] and "imported_from" not in concepts["plain"]


def test_graph_origin_fields_are_for_instructors_only(student):
    with tenant_context():
        _release_with_imported_concept()
    concepts = student.get("/api/v1/courses/L06/graph").json()["concepts"]
    assert concepts and all(set(c) == {"id", "label", "evidence_ids"} for c in concepts)
