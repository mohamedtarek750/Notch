"""The teaching canvas is a bounded presentation contract, not academic evidence."""

import json
from types import SimpleNamespace
from unittest.mock import patch

from apps.learning.teaching import canvas_from_answer, interaction_context, issue
from apps.learning.teaching_canvas import (
    apply_canvas_interaction,
    set_slider,
    validated_canvas,
)


def answer(*sections, citations=("e1",)):
    return {"answer": {"text": "Grounded answer", "locale": "en", "sections": list(sections)},
            "citations": list(citations), "refused": None}


def section(kind="step", text="A cited teaching step", refs=("e1",)):
    return {"kind": kind, "text": text, "evidence_ids": list(refs)}


def test_cited_sections_form_a_versioned_interactive_flow():
    canvas = canvas_from_answer(answer(section("key_idea"), section("step"), section("example")))
    assert canvas == {"kind": "cited_step_flow", "version": 1,
        "nodes": [{"id": f"step-{i}", **node} for i, node in enumerate(
            [section("key_idea"), section("step"), section("example")], 1)],
        "edges": [[0, 1], [1, 2]]}


def test_uncited_unknown_or_unbounded_model_output_never_becomes_a_canvas():
    assert canvas_from_answer(answer(section(refs=("foreign",)))) is None
    assert canvas_from_answer(answer(section(kind="html"))) is None
    assert canvas_from_answer(answer(section(text="x" * 1201))) is None
    assert canvas_from_answer(answer(*[section() for _ in range(9)])) is None
    assert canvas_from_answer(answer({**section(), "script": "alert(1)"})) is None
    assert canvas_from_answer({"refused": {"reason": "no_evidence"}, "citations": []}) is None
    assert canvas_from_answer({"answer": [], "citations": []}) is None
    assert canvas_from_answer({"answer": {"sections": [section()]}, "citations": [["bad"]]}) is None
    assert canvas_from_answer(answer(section(kind=["step"]))) is None


def test_composable_canvas_accepts_only_bounded_cited_data():
    canvas = {"kind": "composable", "version": 2, "active": 0, "primitives": [
        {"id": "plot", "title": "A graph", "kind": "plot", "points": [[0, 0], [1, 2]], "evidence_ids": ["e1"]},
        {"id": "input", "title": "Input", "kind": "slider", "min": 0, "max": 10, "step": 1, "value": 3, "evidence_ids": ["e1"]},
    ]}
    assert validated_canvas(canvas, {"e1"}) == canvas
    assert set_slider(canvas, "input", 7)["primitives"][1]["value"] == 7
    assert set_slider(canvas, "input", 11) is None
    assert validated_canvas({**canvas, "script": "alert(1)"}, {"e1"}) is None
    assert validated_canvas(canvas, {"foreign"}) is None
    assert validated_canvas({**canvas, "primitives": [{**canvas["primitives"][0], "points": [[0, 0], [float("inf"), 2]]}]}, {"e1"}) is None


def test_slider_interactions_require_valid_steps_and_preserve_observed_canvas_state():
    canvas = {"kind": "composable", "version": 2, "active": 0, "primitives": [
        {"id": "plot", "title": "Graph", "kind": "plot", "points": [[0, 0], [1, 2]], "evidence_ids": ["e1"]},
        {"id": "input", "title": "Input", "kind": "slider", "min": 0, "max": 10, "step": 2, "value": 4, "evidence_ids": ["e1"]},
    ]}
    assert validated_canvas(canvas, {"e1"}) == canvas
    assert validated_canvas({**canvas, "primitives": [canvas["primitives"][0], {**canvas["primitives"][1], "value": 3}]}, {"e1"}) is None
    assert set_slider(canvas, "input", 6)["primitives"][1]["value"] == 6
    assert set_slider(canvas, "input", 5) is None
    observed = json.loads(interaction_context(set_slider(canvas, "input", 6)))
    assert observed["components"][0]["points"] == [[0, 0], [1, 2]]
    assert observed["components"][1]["value"] == 6
    assert observed["active"] == 0


def connected_canvas():
    return {
        "kind": "composable", "version": 2, "active": 0,
        "primitives": [
            {"id": "formula", "title": "Rule", "kind": "expression", "expression": "f(x) = 2x", "evidence_ids": ["e1"]},
            {"id": "plot", "title": "Graph", "kind": "plot", "points": [[0, 0], [3, 6]], "evidence_ids": ["e1"]},
            {"id": "table", "title": "Values", "kind": "table", "rows": [["x", "f(x)"], [3, 6]], "evidence_ids": ["e1"]},
            {"id": "input", "title": "Input", "kind": "slider", "min": 0, "max": 10, "step": 1, "value": 3,
             "variable_id": "x", "evidence_ids": ["e1"]},
        ],
        "variables": [
            {"id": "x", "kind": "input", "value": 3},
            {"id": "y", "kind": "derived", "expression": [
                {"op": "variable", "id": "x"}, {"op": "constant", "value": 2}, {"op": "multiply"},
            ]},
        ],
        "bindings": [
            {"component_id": "formula", "target": "expression", "segments": [
                {"text": "f("}, {"variable": "x"}, {"text": ") = "}, {"variable": "y"},
            ]},
            {"component_id": "plot", "target": "points", "points": [
                {"x": [{"op": "constant", "value": 0}], "y": [{"op": "constant", "value": 0}]},
                {"x": [{"op": "variable", "id": "x"}], "y": [{"op": "variable", "id": "y"}]},
            ]},
            {"component_id": "table", "target": "rows", "rows": [
                ["x", "f(x)"],
                [{"expression": [{"op": "variable", "id": "x"}]},
                 {"expression": [{"op": "variable", "id": "y"}]}],
            ]},
            {"component_id": "formula", "target": "highlighted", "expression": [
                {"op": "variable", "id": "x"}, {"op": "constant", "value": 4}, {"op": "greater_than"},
            ]},
        ],
    }


def test_connected_canvas_recomputes_expression_graph_table_and_highlight():
    canvas = validated_canvas(connected_canvas(), {"e1"})
    assert canvas is not None
    assert canvas["primitives"][0]["expression"] == "f(3) = 6"
    assert canvas["primitives"][0]["highlighted"] is False
    assert canvas["primitives"][1]["points"] == [[0, 0], [3, 6]]
    assert canvas["primitives"][2]["rows"] == [["x", "f(x)"], [3, 6]]

    updated = apply_canvas_interaction(canvas, "input", 5)
    assert updated is not None
    assert updated["primitives"][0]["expression"] == "f(5) = 10"
    assert updated["primitives"][0]["highlighted"] is True
    assert updated["primitives"][1]["points"] == [[0, 0], [5, 10]]
    assert updated["primitives"][2]["rows"] == [["x", "f(x)"], [5, 10]]
    observed = json.loads(interaction_context(updated))
    assert observed["components"][1]["points"] == [[0, 0], [5, 10]]
    assert observed["components"][2]["rows"] == [["x", "f(x)"], [5, 10]]
    assert apply_canvas_interaction(canvas, "input", 5.5) is None


def test_connected_canvas_rejects_bad_bindings_and_unsafe_math():
    canvas = connected_canvas()
    assert validated_canvas({**canvas, "bindings": [{**canvas["bindings"][0], "component_id": "missing"}]}, {"e1"}) is None
    assert validated_canvas({**canvas, "variables": [
        canvas["variables"][0],
        {"id": "y", "kind": "derived", "expression": [{"op": "variable", "id": "y"}]},
    ]}, {"e1"}) is None
    assert validated_canvas({**canvas, "variables": [
        canvas["variables"][0],
        {"id": "y", "kind": "derived", "expression": [
            {"op": "variable", "id": "x"}, {"op": "constant", "value": 0}, {"op": "divide"},
        ]},
    ]}, {"e1"}) is None


def test_next_teaching_request_restores_preferences_strategy_question_and_canvas_state():
    session = SimpleNamespace(
        course_id="course-1", release_id="release-1", concept_id="concept-1", objective_id="objective-1",
        turns=[{"role": "student", "kind": "interact", "text": "Input changed to 5."}],
        canvas=apply_canvas_interaction(connected_canvas(), "input", 5),
        strategy="experiment", presentation_locale="ar", presentation_style="analogy",
        presentation_detail="detailed", pending_question="What changes when the input increases?",
        pending_job_id=None, pending_action="", updated_at=None,
    )
    saved = {}
    session.save = lambda update_fields: saved.update(fields=update_fields)
    payload = {"release_id": "release-1", "concept_id": "concept-1"}
    job = SimpleNamespace(pk="job-1")

    concept = SimpleNamespace(id="concept-1", label=SimpleNamespace(en="Linear functions", ar="الدوال الخطية"))

    with patch("apps.learning.teaching.official_tutor_payload", return_value=payload) as build_payload, \
            patch("apps.learning.teaching.official_target", return_value=("release-1", concept)), \
            patch("apps.learning.teaching.enqueue", return_value=job) as enqueue_job:
        issue(SimpleNamespace(ref_user_id="student-1"), session, "Continue this lesson.", "continue")

    args = build_payload.call_args
    assert args.kwargs == {"locale": "ar", "style": "analogy", "detail": "detailed"}
    prompt = args.args[3]
    # A generic "continue" still names the objective, so the engine's course-scope check and retrieval find it.
    assert "Current teaching request: Released learning objective: Linear functions.\n" in prompt
    assert len(prompt) <= 2000
    assert "Current strategy: experiment" in prompt
    assert "What changes when the input increases?" in prompt
    assert '"points":[[0,0],[5,10]]' in prompt
    assert '"rows":[["x","f(x)"],[5,10]]' in prompt
    assert payload["teaching"] is True
    enqueue_job.assert_called_once_with("tutor_answer", "course-1", "student-1", payload)
    assert session.pending_job_id == "job-1"
    assert session.presentation_locale == "ar" and session.presentation_detail == "detailed"
    assert "pending_question" not in saved["fields"]
