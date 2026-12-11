"""Phase 8 (B9): the three Learning Studio events carry ids and fixed choices only, and stay off until review."""

import uuid

import pytest
from django.conf import settings as django_settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.middleware import tenant_context
from apps.learning.models import InteractionEvent
from apps.learning.studio_events import PAYLOAD_KEYS
from apps.learning.tests.test_learning_page import COURSE, ROOT, learner_of, student  # noqa: F401
from apps.learning.tests.test_teaching_states import act, ready, start
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
EVENTS = ROOT + "studio-events"


@pytest.fixture
def recording(settings):
    settings.STUDIO_EVENTS = True


def enable_lab(concept_id, lab_id="function-derivative"):
    with tenant_context():
        RecordRepository().save_lab_settings(COURSE, {"approvals": [{"conceptId": concept_id, "labId": lab_id}]})


def post(client, **body):
    return client.post(EVENTS, body, format="json")


def test_events_are_off_by_default_and_nothing_is_kept(student):  # noqa: F811
    assert django_settings.STUDIO_EVENTS is False
    response = post(student, event_type="preference_changed", client_sequence=1, preference="style", value="analogy")
    assert response.status_code == 200 and response.data == {"recorded": False}
    assert not InteractionEvent.objects.exists()
    # The request is still checked while recording is off.
    assert post(student, event_type="preference_changed", client_sequence=1, preference="style", value="x").status_code == 400


def test_a_preference_change_keeps_only_the_preference_and_its_value(student, recording):  # noqa: F811
    response = post(student, event_type="preference_changed", client_sequence=7, preference="detail", value="brief")
    assert response.status_code == 201 and response.data["recorded"] is True
    event = InteractionEvent.objects.get(pk=response.data["event_id"])
    assert event.event_type == "preference_changed" and event.payload == {"preference": "detail", "value": "brief"}
    assert event.learner == learner_of(student) and event.objective_id is None and event.is_correct is None
    # Same sequence and content is a duplicate; different content is a conflict.
    again = post(student, event_type="preference_changed", client_sequence=7, preference="detail", value="brief")
    assert again.status_code == 200 and again.data["duplicate"] is True and again.data["event_id"] == str(event.pk)
    assert post(student, event_type="preference_changed", client_sequence=7, preference="detail", value="detailed").status_code == 409
    assert post(student, event_type="preference_changed", client_sequence=8, preference="style", value="default").status_code == 201


@pytest.mark.parametrize("body", [
    {"event_type": "preference_changed", "preference": "style", "value": "brief"},
    {"event_type": "preference_changed", "preference": "activity", "value": "lab"},
    {"event_type": "preference_changed", "preference": "style", "value": "analogy", "lab_id": "function-derivative"},
    {"event_type": "preference_changed", "preference": "style"},
    {"event_type": "lab_interaction", "lab_id": "function-derivative", "action": "opened"},
    {"event_type": "lab_interaction", "teaching_session_id": "00000000-0000-0000-0000-000000000000", "lab_id": "other", "action": "opened"},
    {"event_type": "lab_interaction", "teaching_session_id": "00000000-0000-0000-0000-000000000000", "lab_id": "function-derivative", "action": "dragged"},
    {"event_type": "teaching_checkpoint", "teaching_session_id": "00000000-0000-0000-0000-000000000000"},
    {"event_type": "answer_submitted", "preference": "style", "value": "analogy"},
])
def test_a_request_outside_the_fixed_shape_is_rejected(student, recording, body):  # noqa: F811
    assert post(student, client_sequence=1, **body).status_code == 400
    assert not InteractionEvent.objects.exists()


@pytest.mark.parametrize("extra", [{"text": "my answer"}, {"duration_ms": 1200}, {"seconds": 3}])
def test_text_and_duration_are_forbidden_fields(student, recording, extra):  # noqa: F811
    response = post(student, event_type="preference_changed", client_sequence=1, preference="style", value="analogy", **extra)
    assert response.status_code == 400 and response.data["error"]["code"] == "forbidden_field"


def test_a_lab_event_needs_the_learners_own_session_and_a_lab_enabled_for_its_concept(student, recording):  # noqa: F811
    session = start(student)
    body = {"event_type": "lab_interaction", "teaching_session_id": session["id"], "lab_id": "function-derivative"}
    assert post(student, client_sequence=1, action="opened", **body).status_code == 404
    enable_lab("A")
    assert post(student, client_sequence=1, action="opened", **body).status_code == 404
    enable_lab(session["concept_id"])
    for sequence, action in enumerate(("opened", "used", "asked"), start=1):
        assert post(student, client_sequence=sequence, action=action, **body).status_code == 201
    events = InteractionEvent.objects.filter(event_type="lab_interaction").order_by("client_sequence")
    assert [event.payload["action"] for event in events] == ["opened", "used", "asked"]
    assert events[0].payload == {"teaching_session_id": session["id"], "lab_id": "function-derivative", "action": "opened"}
    assert {event.objective_id for event in events} == {session["objective_id"]}
    unknown = {**body, "teaching_session_id": "00000000-0000-0000-0000-000000000000"}
    assert post(student, client_sequence=9, action="opened", **unknown).status_code == 404


def test_a_checkpoint_event_names_the_open_checkpoint_of_the_session(student, recording):  # noqa: F811
    session = start(student)
    body = {"event_type": "teaching_checkpoint", "teaching_session_id": session["id"]}
    assert post(student, client_sequence=1, delivery_id="00000000-0000-0000-0000-000000000000", **body).status_code == 404
    ready(session["id"])
    delivery_id = act(student, session["id"], action="checkpoint").data["session"]["checkpoint"]["delivery_id"]
    response = post(student, client_sequence=2, delivery_id=delivery_id, **body)
    assert response.status_code == 201
    event = InteractionEvent.objects.get(pk=response.data["event_id"])
    assert event.payload == {"teaching_session_id": session["id"], "delivery_id": delivery_id}
    assert event.objective_id == session["objective_id"] and event.delivery_id is None and event.is_correct is None


def other_student():
    from rest_framework.test import APIClient

    from apps.accounts.models import Account
    from apps.accounts.services import accept_consent
    from apps.reference.models import RefCourseAccess, RefMembership, RefUser

    other_id = f"studio-other-{uuid.uuid4().hex}"
    with tenant_context():
        tenant = django_settings.NOTCH_TENANT_ID
        RefUser.objects.create(tenant_id=tenant, id=other_id, name={})
        RefMembership.objects.create(tenant_id=tenant, user_id=other_id, role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id=other_id, course_id=COURSE, access_role="student", active=True)
    account = Account.objects.create_user(university_email=f"{other_id}@example.test", ref_user_id=other_id)
    accept_consent(account, COURSE, django_settings.CONSENT_VERSION)
    client = APIClient()
    client.force_authenticate(account)
    return client


def test_another_learners_session_is_not_found(student, recording):  # noqa: F811
    session = start(student)
    enable_lab(session["concept_id"])
    ready(session["id"])
    delivery_id = act(student, session["id"], action="checkpoint").data["session"]["checkpoint"]["delivery_id"]
    other = other_student()
    lab = {"event_type": "lab_interaction", "teaching_session_id": session["id"], "lab_id": "function-derivative", "action": "opened"}
    check = {"event_type": "teaching_checkpoint", "teaching_session_id": session["id"], "delivery_id": delivery_id}
    assert post(other, client_sequence=1, **lab).status_code == 404
    assert post(other, client_sequence=2, **check).status_code == 404
    assert not InteractionEvent.objects.filter(event_type__in=PAYLOAD_KEYS).exists()


def test_events_need_consent(student, recording):  # noqa: F811
    from apps.accounts.services import withdraw_consent

    withdraw_consent(student.handler._force_user, COURSE, django_settings.CONSENT_VERSION)
    response = post(student, event_type="preference_changed", client_sequence=1, preference="style", value="analogy")
    assert response.status_code == 409 and response.data["error"]["code"] == "consent_required"


def test_the_database_rejects_any_other_payload_key(student):  # noqa: F811
    learner = learner_of(student)
    now = timezone.now()
    for sequence, (event_type, keys) in enumerate(PAYLOAD_KEYS.items(), start=1):
        payload = dict.fromkeys(keys, "x")
        InteractionEvent.objects.create(learner=learner, course_id=COURSE, event_type=event_type, occurred_at=now,
                                        client_sequence=sequence, payload=payload)
        with pytest.raises(IntegrityError), transaction.atomic():
            InteractionEvent.objects.create(learner=learner, course_id=COURSE, event_type=event_type, occurred_at=now,
                                            client_sequence=100 + sequence, payload={**payload, "text": "free text"})
