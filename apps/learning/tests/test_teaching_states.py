"""Phase 3: teaching session states, interrupting a segment, and graded checkpoints from the approved bank."""

import pytest

from apps.accounts.models import Preference
from apps.jobs.models import EngineJob
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    MasterySnapshot,
    TeachingSession,
)
from apps.learning.teaching import TRANSITIONS, segment_state
from apps.learning.tests.test_learning_page import (  # noqa: F401
    COURSE,
    ROOT,
    TARGET,
    learner_of,
    student,
)

pytestmark = pytest.mark.django_db
TEACHING = ROOT + "teaching"
ATTEMPTS = f"/api/v1/courses/{COURSE}/attempts"


def start(client, locale="en"):
    response = client.post(TEACHING, {"objective_id": TARGET, "locale": locale}, format="json")
    assert response.status_code == 201
    return response.data["session"]


def act(client, session_id, **body):
    return client.post(f"{TEACHING}/{session_id}/actions", body, format="json")


def ready(session_id, state="explaining"):
    """A session whose segment has arrived: no job pending."""
    TeachingSession.objects.filter(pk=session_id).update(state=state, pending_job_id=None, pending_action="")


def teaching(strategy="direct", next_action="explain", question=""):
    return {"strategy": strategy, "next_action": next_action, "informal_question": question,
            "response_interpretation": "not_assessed", "canvas": None}


def test_the_server_decides_the_state_of_a_completed_segment():
    assert segment_state("respond", teaching(), {}) == "feedback"
    assert segment_state("continue", teaching(next_action="ask", question="Why?"), {}) == "awaiting_response"
    assert segment_state("continue", teaching(next_action="ask", question=" "), {}) == "explaining"
    assert segment_state("continue", teaching(strategy="worked_example"), {}) == "demonstrating"
    assert segment_state("continue", teaching(strategy="experiment"), {}) == "exploring"
    assert segment_state("continue", teaching(next_action="investigate"), {}) == "exploring"
    assert segment_state("continue", teaching(), {"kind": "composable"}) == "exploring"
    assert segment_state("introduction", None, {}) == "explaining"
    # Phase 6: during the diagnosis detour the only action is the detour itself (to come back).
    assert TRANSITIONS["remediating"] == frozenset({"detour"})


def test_a_new_session_waits_for_its_first_segment_and_rejects_other_actions_with_409(student):  # noqa: F811
    session = start(student)
    assert session["state"] == "initializing" and session["waiting"] is True and session["checkpoint"] is None
    for body in ({"action": "continue"}, {"action": "checkpoint"}, {"action": "complete"}, {"action": "respond", "text": "x"}):
        response = act(student, session["id"], **body)
        assert response.status_code == 409, body
        assert response.data["error"]["code"] == "invalid_transition"


def test_a_question_interrupts_the_segment_being_prepared(student):  # noqa: F811
    session = start(student)
    first_job = TeachingSession.objects.get(pk=session["id"]).pending_job_id
    response = act(student, session["id"], action="ask", text="What does this symbol mean?")
    assert response.status_code == 202
    saved = TeachingSession.objects.get(pk=session["id"])
    assert EngineJob.objects.get(pk=first_job).status == "cancelled"
    assert saved.pending_job_id not in (None, first_job) and saved.pending_action == "ask"
    kinds = [(turn["role"], turn["kind"]) for turn in saved.turns]
    assert kinds[-2:] == [("system", "interrupted"), ("student", "ask")]
    # Only a question can interrupt.
    assert act(student, session["id"], action="continue").status_code == 409


def test_an_interrupt_after_the_engine_finished_still_answers_the_question(student):  # noqa: F811
    session = start(student)
    job = TeachingSession.objects.get(pk=session["id"]).pending_job_id
    EngineJob.objects.filter(pk=job).update(status="processing")
    assert act(student, session["id"], action="ask", text="Why?").status_code == 202
    assert EngineJob.objects.get(pk=job).status == "cancelled"


def test_a_checkpoint_is_one_bank_item_answered_once_through_the_attempt_service(student):  # noqa: F811
    session = start(student)
    ready(session["id"])
    opened = act(student, session["id"], action="checkpoint")
    assert opened.status_code == 200
    checkpoint = opened.data["session"]["checkpoint"]
    assert opened.data["session"]["state"] == "assessing" and checkpoint["answered"] is False
    item = checkpoint["item"]
    assert item["objective_id"] == TARGET and item["delivery_id"] == checkpoint["delivery_id"]
    assert "key" not in item and "correct_option_id" not in item and "feedback" not in item

    # Repeating the request returns the same open item: no second delivery.
    again = act(student, session["id"], action="checkpoint")
    assert again.data["session"]["checkpoint"]["delivery_id"] == checkpoint["delivery_id"]
    assert Delivery.objects.filter(learner=learner_of(student), context="practice").count() == 1
    # While it is open, the teacher is not consulted.
    for body in ({"action": "ask", "text": "Which option?"}, {"action": "continue"}, {"action": "complete"}):
        assert act(student, session["id"], **body).status_code == 409, body
    assert TeachingSession.objects.get(pk=session["id"]).pending_job_id is None

    key = Delivery.objects.get(pk=checkpoint["delivery_id"]).key_ref
    attempt = {"delivery_id": checkpoint["delivery_id"], "client_sequence": 7001, "selected_option_id": key, "context": "practice"}
    answered = student.post(ATTEMPTS, attempt, format="json")
    assert answered.status_code in (200, 201) and answered.data["is_correct"] is True
    repeated = student.post(ATTEMPTS, attempt, format="json")
    assert repeated.data["duplicate"] is True
    events = InteractionEvent.objects.filter(learner=learner_of(student), event_type="answer_submitted")
    assert events.count() == 1
    assert MasterySnapshot.objects.filter(based_on_event_id=events.get().pk).count() == 1

    resumed = student.get(TEACHING, {"objective_id": TARGET}).data["session"]
    assert resumed["state"] == "feedback"
    assert resumed["checkpoint"] == {"delivery_id": checkpoint["delivery_id"], "answered": True, "is_correct": True}
    assert resumed["turns"][-1]["kind"] == "checkpoint" and resumed["turns"][-1]["is_correct"] is True
    # Reading the session again changes nothing more.
    assert student.get(TEACHING, {"objective_id": TARGET}).data["session"]["turns"] == resumed["turns"]
    assert events.count() == 1

    # The next segment knows the outcome (not the item) and closes the checkpoint.
    continued = act(student, session["id"], action="continue")
    assert continued.status_code == 202
    # The state changes when the new segment arrives; until then it still describes the last one.
    assert continued.data["session"]["checkpoint"] is None and continued.data["session"]["state"] == "feedback"
    assert continued.data["session"]["waiting"] is True
    job = EngineJob.objects.get(pk=TeachingSession.objects.get(pk=session["id"]).pending_job_id)
    assert "answered a formal checkpoint question on this objective correctly" in job.payload["question"]


def test_a_learner_can_leave_an_unanswered_checkpoint(student):  # noqa: F811
    session = start(student)
    ready(session["id"])
    act(student, session["id"], action="checkpoint")
    left = act(student, session["id"], action="return")
    assert left.status_code == 202
    assert left.data["session"]["checkpoint"] is None and left.data["session"]["state"] == "explaining"
    assert not InteractionEvent.objects.filter(event_type="answer_submitted").exists()
    assert not MasterySnapshot.objects.exists()


def test_completing_the_lesson_and_reopening_it(student):  # noqa: F811
    session = start(student)
    ready(session["id"], "awaiting_response")
    completed = act(student, session["id"], action="complete")
    assert completed.status_code == 200 and completed.data["session"]["state"] == "completed"
    assert act(student, session["id"], action="respond", text="An answer").status_code == 409
    assert act(student, session["id"], action="complete").status_code == 409
    reopened = act(student, session["id"], action="continue")
    assert reopened.status_code == 202 and reopened.data["session"]["state"] == "explaining"
    # A segment is now being prepared, so a checkpoint must wait.
    assert act(student, session["id"], action="checkpoint").status_code == 409


def test_checkpoint_and_complete_take_no_other_fields(student):  # noqa: F811
    session = start(student)
    ready(session["id"])
    assert act(student, session["id"], action="checkpoint", index=0).status_code == 400
    assert act(student, session["id"], action="complete", text="done").status_code == 400


def test_the_remediating_state_accepts_no_teaching_action(student):  # noqa: F811
    session = start(student)
    ready(session["id"], "remediating")
    # A real open check behind the detour; without one the session would return to the lesson on its own.
    episode = student.post(ROOT + "diagnosis", {"target_objective_id": TARGET, "prerequisite_objective_id": "c:A"},
                           format="json").data
    TeachingSession.objects.filter(pk=session["id"]).update(detour={"episode_id": episode["id"], "return_state": "explaining"})
    for body in ({"action": "continue"}, {"action": "ask", "text": "?"}, {"action": "checkpoint"}):
        assert act(student, session["id"], **body).status_code == 409


@pytest.mark.parametrize(("choice", "locale", "dialect"), [
    ("egyptian_arabic", "ar", "egyptian"), ("egyptian_arabic", "en", None), ("arabic_technical", "ar", None)])
def test_egyptian_arabic_reaches_the_tutor_only_for_arabic_explanations(student, choice, locale, dialect):  # noqa: F811
    Preference.objects.update_or_create(account=student.handler._force_user,
                                        defaults={"onboarding_draft": {"learning_language": choice}})
    session = start(student, locale)
    job = EngineJob.objects.get(pk=TeachingSession.objects.get(pk=session["id"]).pending_job_id)
    assert job.payload.get("dialect") == dialect
