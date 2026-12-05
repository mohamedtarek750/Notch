import copy

import pytest

from apps.reference.schemas import (
    BankSettingsData,
    GraphReleaseData,
    ItemData,
    RecordValidationError,
    build,
    to_json,
)


def bil(text="t"):
    return {"ar": f"ar {text}", "en": text}


def item(**changes):
    base = {
        "kind": "choice", "difficulty": "easy", "stem": bil("q"),
        "options": [{"id": "a", "label": bil("A")}, {"id": "b", "label": bil("B")}],
        "key": "a", "feedback": bil("f"), "rubric": bil("r"), "hints": [bil("h")],
        "evidenceIds": ["e1"], "objectiveId": "c:x",
    }
    return {**base, **changes}


def concept(i, **extra):
    return {"id": f"c{i}", "label": bil(f"c{i}"), "aliases": [], "evidenceIds": ["e1"], **extra}


def edge(a, b, kind="prerequisite", **extra):
    return {"from": a, "to": b, "type": kind, "evidenceIds": ["e1"], "reason": bil("why"), **extra}


def graph(concepts, edges):
    return {"graph": {"concepts": concepts, "edges": edges}}


def test_valid_item_builds():
    assert build(ItemData, item()).options[0].id == "a"


@pytest.mark.parametrize("bad", [
    item(options=[{"id": "A!", "label": bil()}]),
    item(options=[{"id": "1a", "label": bil()}]),
    item(options=[{"id": "a" * 22, "label": bil()}]),
    item(options=[{"id": f"o{i}", "label": bil()} for i in range(7)]),
    item(steps=[bil()]),
    item(steps=[bil() for _ in range(9)]),
    item(hints=[bil() for _ in range(4)]),
    item(evidenceIds=[]),
    item(evidenceIds=["a", "b", "c", "d", "e"]),
    item(key="k" * 101),
    item(stem={"ar": "x" * 1501, "en": "x"}),
    item(stem={"ar": "  ", "en": "x"}),
])
def test_invalid_item_payloads(bad):
    with pytest.raises(RecordValidationError):
        build(ItemData, bad)


def test_valid_steps_accepted():
    assert len(build(ItemData, item(steps=[bil(), bil()])).steps) == 2


@pytest.mark.parametrize("bad", [
    graph([], []),
    graph([concept(i) for i in range(501)], []),
    graph([concept(1), concept(2)], [edge("c1", "c2", kind="bogus")]),
    graph([concept(1), concept(2)], [edge("c1", "c2"), edge("c1", "c2")]),
    graph([concept(1)], [edge("c1", "c1")]),
    graph([concept(1), concept(1)], []),
    graph([{**concept(1), "id": "x" * 121}], []),
    graph([{**concept(1), "aliases": ["a"] * 51}], []),
    graph([{**concept(1), "aliases": ["a" * 151]}], []),
    graph([{**concept(1), "aliases": [""]}], []),
    graph([{**concept(1), "evidenceIds": ["e"] * 161}], []),
    graph([{**concept(1), "referenceLinks": [{}] * 9}], []),
    graph([{**concept(1), "scope": "global"}], []),
    graph([{**concept(1), "coverageLevel": "x"}], []),
    graph([{**concept(1), "sense": "s" * 181}], []),
    graph([concept(1), concept(2)], [{**edge("c1", "c2"), "evidenceIds": ["e"] * 161}]),
])
def test_invalid_graph_payloads(bad):
    with pytest.raises(RecordValidationError):
        build(GraphReleaseData, bad)


def test_graph_edge_count_bound():
    concepts = [concept(i) for i in range(60)]
    edges = [edge(f"c{a}", f"c{b}", kind="related") for a in range(60) for b in range(60) if a != b][:1501]
    with pytest.raises(RecordValidationError):
        build(GraphReleaseData, graph(concepts, edges))


def test_imported_concept_without_evidence_is_accepted():
    data = graph([concept(1), {**concept(2), "evidenceIds": [], "scope": "foundation", "importedFrom": "C1"}], [])
    assert build(GraphReleaseData, data).graph.concepts[1].extra["importedFrom"] == "C1"


def test_nested_unknown_keys_survive_round_trip():
    raw = {
        "graph": {
            "concepts": [{**concept(1), "label": {**bil(), "fr": "x"}, "engineNote": 1}, concept(2)],
            "edges": [edge("c1", "c2", engineEdge=True, reason={**bil(), "de": "y"})],
            "layoutHint": {"k": 1},
        },
        "publishedBy": "u", "publishedAt": "t", "proposalIds": [], "fixture": False, "coverage": {"a": 1},
    }
    assert to_json(build(GraphReleaseData, copy.deepcopy(raw))) == raw


def test_item_and_weights_unknown_keys_survive():
    raw = item(options=[{"id": "a", "label": bil(), "weight": 2}, {"id": "b", "label": bil()}], extraTop=1,
               stem={**bil(), "fr": "z"})
    assert to_json(build(ItemData, copy.deepcopy(raw)))["options"][0]["weight"] == 2
    assert to_json(build(ItemData, copy.deepcopy(raw)))["stem"]["fr"] == "z"
    settings = {"kinds": {"choice": 1, "critique": 0, "open": 0, "transfer": 0, "future": 3},
                "difficulty": {"easy": 1, "medium": 0, "hard": 0, "expert": 2}, "perConcept": 2,
                "styleNotes": "", "exemplars": []}
    assert to_json(build(BankSettingsData, copy.deepcopy(settings))) == settings
