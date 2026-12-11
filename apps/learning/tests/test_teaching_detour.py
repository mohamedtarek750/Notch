"""Phase 6: a diagnosis detour offered from the teaching session after repeated errors, and the way back (B7)."""

import pytest

from apps.jobs.models import EngineJob
from apps.learning.models import Delivery, DiagnosisEpisode, TeachingSession
from apps.learning.tests.test_learning_page import (  # noqa: F401
    ROOT,
    TARGET,
    learner_of,
    student,
)
from apps.learning.tests.test_teaching_states import (
    ATTEMPTS,
    TEACHING,
    act,
    ready,
    start,
)

pytestmark = pytest.mark.django_db


def checkpoint_turn(is_correct=False, independent=True):
    return {"role": "system", "kind": "checkpoint", "is_correct": is_correct, "independent": independent, "text": ""}


def answered(session_id, *turns, state="feedback"):
    """A session that has graded checkpoint outcomes in its turns and no segment pending."""
    TeachingSession.objects.filter(pk=session_id).update(turns=list(turns), state=state, pending_job_id=None,
                                                         pending_action="")


def session_of(client):
    return client.get(TEACHING, {"objective_id": TARGET}).data["session"]


def test_a_check_is_offered_only_after_two_independent_wrong_checkpoint_answers(student):  # noqa: F811
    session = start(student)
    answered(session["id"], checkpoint_turn())
    assert session_of(student)["detour"] is None
    # Assisted answers, correct answers and older turns without the flag do not count.
    answered(session["id"], checkpoint_turn(), checkpoint_turn(independent=False), checkpoint_turn(is_correct=True),
             {"role": "system", "kind": "checkpoint", "is_correct": False, "text": ""})
    assert session_of(student)["detour"] is None
    answered(session["id"], checkpoint_turn(), checkpoint_turn())
    detour = session_of(student)["detour"]
    # Every prerequisite lacks evidence here; the shallowest, first in graph order, is offered.
    assert detour["status"] == "offered" and detour["wrong_answers"] == 2
    assert detour["prerequisite"]["objective_id"] == "c:A"
    # Nothing is offered while a graded question is open or a segment is being prepared.
    answered(session["id"], checkpoint_turn(), checkpoint_turn(), state="assessing")
    assert session_of(student)["detour"] is None


def test_declining_keeps_the_lesson_and_waits_for_two_more_errors(student):  # noqa: F811
    session = start(student)
    answered(session["id"], checkpoint_turn(), checkpoint_turn())
    declined = act(student, session["id"], action="detour", decision="decline")
    assert declined.status_code == 200
    data = declined.data["session"]
    assert data["detour"] is None and data["state"] == "feedback" and data["turns"][-1]["kind"] == "detour_declined"
    assert not DiagnosisEpisode.objects.exists()
    turns = TeachingSession.objects.get(pk=session["id"]).turns
    TeachingSession.objects.filter(pk=session["id"]).update(turns=[*turns, checkpoint_turn()])
    assert session_of(student)["detour"] is None
    TeachingSession.objects.filter(pk=session["id"]).update(turns=[*turns, checkpoint_turn(), checkpoint_turn()])
    assert session_of(student)["detour"]["status"] == "offered"


def test_accepting_starts_a_reactive_check_and_returning_resumes_the_same_step(student):  # noqa: F811
    session = start(student)
    answered(session["id"], checkpoint_turn(), checkpoint_turn(), state="exploring")
    accepted = act(student, session["id"], action="detour", decision="accept")
    assert accepted.status_code == 200
    data = accepted.data["session"]
    assert data["state"] == "remediating" and data["detour"]["status"] == "active"
    episode = DiagnosisEpisode.objects.get(pk=data["detour"]["episode_id"])
    assert (episode.trigger, episode.target_objective_id, episode.prerequisite_objective_id, episode.depth) == (
        "reactive", TARGET, "c:A", 1)
    assert episode.learner == learner_of(student) and episode.policy_version == "d43-provisional-1"
    # The lecture page's check panel finds it as the open check for this goal.
    assert student.get(ROOT + "diagnosis", {"target_objective_id": TARGET}).data["active"]["id"] == str(episode.pk)
    # The teacher waits: no teaching action, no second detour.
    for body in ({"action": "continue"}, {"action": "ask", "text": "?"}, {"action": "checkpoint"},
                 {"action": "detour", "decision": "accept"}, {"action": "detour", "decision": "decline"}):
        assert act(student, session["id"], **body).status_code == 409, body
    assert TeachingSession.objects.get(pk=session["id"]).pending_job_id is None

    back = act(student, session["id"], action="detour", decision="return")
    assert back.status_code == 200
    data = back.data["session"]
    assert data["state"] == "exploring" and data["detour"] is None
    assert data["turns"][-1]["kind"] == "detour_return" and data["turns"][-1]["outcome"] is None
    episode.refresh_from_db()
    assert episode.stage == "closed" and episode.exit_reason == "learner_exit" and episode.outcome is None
    assert act(student, session["id"], action="detour", decision="return").status_code == 409

    continued = act(student, session["id"], action="continue")
    assert continued.status_code == 202
    job = EngineJob.objects.get(pk=TeachingSession.objects.get(pk=session["id"]).pending_job_id)
    assert "came back from a short prerequisite check of" in job.payload["question"]
    assert "was left before a result" in job.payload["question"]


def test_a_check_closed_on_the_lecture_page_returns_the_session_on_its_own(student):  # noqa: F811
    session = start(student)
    answered(session["id"], checkpoint_turn(), checkpoint_turn())
    episode_id = act(student, session["id"], action="detour", decision="accept").data["session"]["detour"]["episode_id"]
    assert student.post(f"{ROOT}diagnosis/{episode_id}/exit").status_code == 200
    data = session_of(student)
    assert data["state"] == "feedback" and data["turns"][-1]["kind"] == "detour_return"
    # Reading again adds nothing.
    assert session_of(student)["turns"] == data["turns"]


def test_accepting_resumes_an_open_check_of_the_same_prerequisite(student):  # noqa: F811
    opened = student.post(ROOT + "diagnosis", {"target_objective_id": TARGET, "prerequisite_objective_id": "c:A"},
                          format="json").data
    session = start(student)
    answered(session["id"], checkpoint_turn(), checkpoint_turn())
    accepted = act(student, session["id"], action="detour", decision="accept").data["session"]
    assert accepted["detour"]["episode_id"] == opened["id"]
    assert DiagnosisEpisode.objects.count() == 1


def test_detour_requests_are_validated(student):  # noqa: F811
    session = start(student)
    ready(session["id"])
    assert act(student, session["id"], action="detour").status_code == 400
    assert act(student, session["id"], action="detour", decision="maybe").status_code == 400
    assert act(student, session["id"], action="detour", decision="accept", text="x").status_code == 400
    assert act(student, session["id"], action="continue", decision="accept").status_code == 400
    # Nothing is offered yet, and there is nothing to return from.
    assert act(student, session["id"], action="detour", decision="accept").status_code == 409
    assert act(student, session["id"], action="detour", decision="decline").status_code == 409
    assert act(student, session["id"], action="detour", decision="return").status_code == 409


def test_a_real_wrong_checkpoint_answer_is_recorded_as_independent(student):  # noqa: F811
    session = start(student)
    ready(session["id"])
    checkpoint = act(student, session["id"], action="checkpoint").data["session"]["checkpoint"]
    delivery = Delivery.objects.get(pk=checkpoint["delivery_id"])
    wrong = next(option["id"] for option in checkpoint["item"]["options"] if option["id"] != delivery.key_ref)
    attempt = {"delivery_id": checkpoint["delivery_id"], "client_sequence": 7101, "selected_option_id": wrong,
               "context": "practice"}
    assert student.post(ATTEMPTS, attempt, format="json").data["is_correct"] is False
    turn = session_of(student)["turns"][-1]
    assert (turn["kind"], turn["is_correct"], turn["independent"]) == ("checkpoint", False, True)
