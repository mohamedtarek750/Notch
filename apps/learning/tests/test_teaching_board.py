"""Phase 4: whiteboard components, progressive reveal of a board, and board history in the timeline."""

import pytest

from apps.jobs.models import EngineJob
from apps.learning import teaching
from apps.learning.models import TeachingSession
from apps.learning.teaching_canvas import last_reveal_step, validated_canvas
from apps.learning.tests.test_learning_page import ROOT, TARGET, student  # noqa: F401

pytestmark = pytest.mark.django_db
TEACHING = ROOT + "teaching"


def board(**extra):
    return {"kind": "composable", "version": 2, "active": 0, "primitives": [
        {"id": "idea", "title": "Idea", "kind": "expression", "expression": "y = 2x", "evidence_ids": ["e1"],
         "reveal": 0, "note": "Start from the rule."},
        {"id": "loop", "title": "Code from the lecture", "kind": "code", "lines": ["for x in range(3):", "    print(2 * x)"],
         "evidence_ids": ["e1"], "reveal": 1},
        {"id": "flow", "title": "Whiteboard", "kind": "diagram", "evidence_ids": ["e1"], "reveal": 2,
         "shapes": [{"shape": "box", "label": "Input x", "x": 0, "y": 1}, {"shape": "circle", "label": "Double", "x": 2, "y": 1},
                    {"shape": "note", "label": "Output y", "x": 4, "y": 1}],
         "arrows": [[0, 1], [1, 2]]},
    ], **extra}


def test_code_diagram_reveal_and_notes_are_bounded_cited_data():
    canvas = board()
    assert validated_canvas(canvas, {"e1"}) == canvas
    assert last_reveal_step(canvas) == 2
    parts = canvas["primitives"]

    def with_part(index, **change):
        primitives = [dict(part) for part in parts]
        primitives[index].update(change)
        return {**canvas, "primitives": primitives}

    rejected = [
        with_part(0, reveal=6), with_part(0, reveal=-1), with_part(0, reveal=True), with_part(0, note=""),
        with_part(0, note="x" * 161), with_part(1, lines=[]), with_part(1, lines=["   "]),
        with_part(1, lines=["x"] * 13), with_part(1, lines=["x" * 161]), with_part(1, language="python"),
        with_part(2, shapes=[{"shape": "star", "label": "A", "x": 0, "y": 0}]),
        with_part(2, shapes=[{"shape": "box", "label": "A", "x": 6, "y": 0}]),
        with_part(2, shapes=[{"shape": "box", "label": "A", "x": 0, "y": 4}]),
        with_part(2, shapes=[{"shape": "box", "label": "A", "x": 0, "y": 0}, {"shape": "box", "label": "B", "x": 0, "y": 0}],
                  arrows=[]),
        with_part(2, shapes=[{"shape": "box", "label": "A", "x": 0, "y": 0, "html": "<b>"}]),
        with_part(2, arrows=[[0, 3]]), with_part(2, arrows=[[1, 1]]), with_part(2, arrows=[[0, 1, 2]]),
        with_part(2, shapes=[{"shape": "box", "label": f"S{i}", "x": i % 6, "y": i // 6} for i in range(9)], arrows=[]),
    ]
    for candidate in rejected:
        assert validated_canvas(candidate, {"e1"}) is None, candidate
    # A slider keeps its own increment `step`; reveal order is the separate `reveal` field.
    slider = {"id": "s", "title": "x", "kind": "slider", "min": 0, "max": 4, "step": 1, "value": 2,
              "evidence_ids": ["e1"], "reveal": 1}
    assert validated_canvas({**canvas, "primitives": [slider]}, {"e1"}) is not None
    assert last_reveal_step({"kind": "cited_step_flow", "nodes": []}) == 0


def session_with(student, canvas, reveal_step=0):  # noqa: F811
    response = student.post(TEACHING, {"objective_id": TARGET, "locale": "en"}, format="json")
    assert response.status_code == 201
    TeachingSession.objects.filter(pk=response.data["session"]["id"]).update(
        state="explaining", pending_job_id=None, pending_action="", canvas=canvas, reveal_step=reveal_step)
    return response.data["session"]["id"]


def act(client, session_id, **body):
    return client.post(f"{TEACHING}/{session_id}/actions", body, format="json")


def test_the_learner_reveals_a_board_step_by_step_and_it_survives_a_reload(student):  # noqa: F811
    session_id = session_with(student, board())
    shown = student.get(TEACHING, {"objective_id": TARGET}).data["session"]
    assert (shown["reveal_step"], shown["last_reveal_step"]) == (0, 2)
    first = act(student, session_id, action="reveal")
    assert first.status_code == 200 and first.data["session"]["reveal_step"] == 1
    assert act(student, session_id, action="reveal", index=2).data["session"]["reveal_step"] == 2
    assert student.get(TEACHING, {"objective_id": TARGET}).data["session"]["reveal_step"] == 2
    # Past the last step, or with other fields, is refused; going back to an earlier step is allowed.
    assert act(student, session_id, action="reveal").status_code == 400
    assert act(student, session_id, action="reveal", index=1, text="x").status_code == 400
    assert act(student, session_id, action="reveal", index=0).data["session"]["reveal_step"] == 0
    # A board without reveal order has only step 0, and revealing is not a teaching job.
    TeachingSession.objects.filter(pk=session_id).update(reveal_step=0, canvas={**board(), "primitives": [
        {key: value for key, value in part.items() if key != "reveal"} for part in board()["primitives"]]})
    assert act(student, session_id, action="reveal").status_code == 400
    assert act(student, session_id, action="reveal", index=0).status_code == 200
    assert not TeachingSession.objects.get(pk=session_id).pending_job_id


def test_reveal_waits_like_the_other_teaching_actions(student):  # noqa: F811
    session_id = session_with(student, board())
    TeachingSession.objects.filter(pk=session_id).update(state="assessing")
    response = act(student, session_id, action="reveal")
    assert response.status_code == 409 and response.data["error"]["code"] == "invalid_transition"


def test_each_new_segment_keeps_its_board_for_the_timeline_and_starts_unrevealed(student, monkeypatch):  # noqa: F811
    session_id = session_with(student, board(), reveal_step=2)
    saved = TeachingSession.objects.get(pk=session_id)
    turns = [{"role": "teacher", "kind": "continue", "text": f"Segment {n}", "board": board()} for n in range(9)]
    job = EngineJob.objects.create(kind="tutor_answer", course_id=saved.course_id, requested_by=student.handler._force_user.ref_user_id,
                                   payload={}, idempotency_key="phase4-board", status="completed")
    TeachingSession.objects.filter(pk=session_id).update(turns=turns, pending_job_id=job.pk, pending_action="continue")
    answer = {"refused": None, "citations": ["e1"], "answer": {"text": "Next.", "sections": [], "teaching": {
        "strategy": "step_by_step", "next_action": "explain", "informal_question": "", "response_interpretation": "not_assessed",
        "canvas": board()}}}
    # Source re-checks of earlier turns are covered elsewhere; this test is about the stored boards.
    monkeypatch.setattr(teaching, "recheck_sources", lambda user, session: None)
    monkeypatch.setattr(teaching, "check_tutor_result", lambda user, job: None)
    monkeypatch.setattr(teaching, "job_result", lambda job: answer)
    session = student.get(TEACHING, {"objective_id": TARGET}).data["session"]
    assert session["reveal_step"] == 0 and session["last_reveal_step"] == 2
    teacher = [turn for turn in session["turns"] if turn["role"] == "teacher"]
    assert teacher[-1]["board"] == board()
    assert sum("board" in turn for turn in teacher) == teaching.BOARD_HISTORY
    assert "board" not in teacher[1] and "board" in teacher[-teaching.BOARD_HISTORY]
