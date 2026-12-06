"""The teaching canvas is a bounded presentation contract, not academic evidence."""

import json

from apps.learning.teaching import canvas_from_answer, interaction_context
from apps.learning.teaching_canvas import set_slider, validated_canvas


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
