"""D43(3) bands and warning levels, and the readiness / next-activity rules. Pure."""

import pytest

from apps.learning.domain.evidence import (
    MAX_PREREQ_DEPTH,
    MIN_EVIDENCE,
    MINOR_BELOW,
    REASONS,
    SIGNIFICANT_BELOW,
    STRUGGLE_MISSES,
    evidence_band,
    highest_level,
    is_struggling,
    next_activity,
    recommend,
    warning_level,
)
from apps.learning.domain.prerequisites import prerequisite_walk, sub_concepts


def test_d43_constants():
    assert (SIGNIFICANT_BELOW, MINOR_BELOW, MIN_EVIDENCE, MAX_PREREQ_DEPTH, STRUGGLE_MISSES) == (0.5, 0.7, 3, 2, 2)


@pytest.mark.parametrize("n,status,band", [
    (0, "unassessed", "not_assessed"),
    (1, "developing", "insufficient_evidence"),
    (2, "secure", "insufficient_evidence"),
    (3, "secure", "mastered"),
    (3, "developing", "developing"),
    (7, "developing", "developing"),
])
def test_evidence_band_never_mastered_below_three(n, status, band):
    assert evidence_band(n, status) == band


@pytest.mark.parametrize("p,n,level", [
    (0.1, 0, "low_confidence"),
    (0.1, 2, "low_confidence"),
    (0.9, 2, "low_confidence"),
    (0.4999, 3, "significant"),
    (0.5, 3, "minor"),
    (0.6999, 3, "minor"),
    (0.7, 3, None),
    (0.99, 10, None),
])
def test_warning_level_boundaries(p, n, level):
    assert warning_level(p, n) == level


def test_highest_level_orders_significant_minor_low():
    assert highest_level([None, "low_confidence", "minor"]) == "minor"
    assert highest_level(["minor", "significant", "low_confidence"]) == "significant"
    assert highest_level([None, None]) is None
    assert highest_level([]) is None


def prereq(concept, p, n, depth=1):
    return {"concept_id": concept, "p_mastery": p, "n_evidence": n, "depth": depth, "warning_level": warning_level(p, n)}


def test_recommend_proceed_minor_and_low_confidence():
    assert recommend([prereq("a", 0.9, 3)], set(), set()) == {"action": "proceed", "target": None, "reason_code": "prerequisites_strong"}
    assert recommend([], set(), set())["action"] == "proceed"
    assert recommend([prereq("a", 0.6, 3), prereq("b", 0.9, 1)], set(), set())["action"] == "learn_with_support"
    assert recommend([prereq("a", 0.6, 3)], set(), set())["reason_code"] == "minor_gap"
    low = recommend([prereq("a", 0.2, 0)], set(), set())
    assert (low["action"], low["reason_code"]) == ("collect_evidence", "low_confidence")


def test_recommend_weakest_significant_then_confirmed():
    prerequisites = [prereq("a", 0.3, 3), prereq("b", 0.2, 4, depth=2), prereq("c", 0.2, 3, depth=1)]
    first = recommend(prerequisites, set(), set())
    assert first == {"action": "diagnostic_first", "target": "c", "reason_code": "significant_gap"}
    # A confirmed gap on another prerequisite does not move the candidate.
    assert recommend(prerequisites, {"a"}, {"a"})["action"] == "diagnostic_first"
    assert recommend(prerequisites, {"c"}, set())["action"] == "diagnostic_first"
    assert recommend(prerequisites, {"c"}, {"c"}) == {"action": "remediate", "target": "c", "reason_code": "confirmed_gap"}


def test_recommend_gap_resolved():
    resolved = recommend([prereq("a", 0.9, 5)], {"a"}, {"a"})
    assert resolved == {"action": "proceed", "target": None, "reason_code": "gap_resolved"}
    assert recommend([prereq("a", 0.6, 5)], {"a"}, set())["reason_code"] == "gap_resolved"


def test_checked_prerequisite_without_enough_evidence_is_not_resolved():
    """A check that has not yet produced MIN_EVIDENCE independent answers resolves nothing."""
    pending = recommend([prereq("a", 0.4, 1)], {"a"}, {"a"})
    assert pending == {"action": "collect_evidence", "target": None, "reason_code": "low_confidence"}


@pytest.mark.parametrize("state,expected", [
    ({"status": "developing", "independent_families": 2, "correct_families": 0}, True),
    ({"status": "developing", "independent_families": 3, "correct_families": 2}, False),
    ({"status": "secure", "independent_families": 4, "correct_families": 4}, False),
    ({"status": "unassessed", "independent_families": 0, "correct_families": 0}, False),
])
def test_is_struggling_uses_independent_misses(state, expected):
    assert is_struggling(state) is expected


def test_next_activity_rules():
    readiness = {"action": "proceed", "target": None, "reason_code": "prerequisites_strong"}
    assert next_activity(readiness, False, [prereq("a", 0.9, 3)]) == {"activity": "practice", "concept_id": None, "reason_code": "prerequisites_strong"}
    assert next_activity({"action": "diagnostic_first", "target": "a", "reason_code": "significant_gap"}, False, [])["activity"] == "prerequisite_check"
    assert next_activity({"action": "remediate", "target": "a", "reason_code": "confirmed_gap"}, True, [])["activity"] == "remediation"
    weak = [prereq("a", 0.65, 3), prereq("b", 0.55, 3, depth=2), prereq("c", 0.1, 1)]
    assert next_activity(readiness, True, weak) == {"activity": "prerequisite_check", "concept_id": "b", "reason_code": "struggle_prerequisite"}
    assert next_activity(readiness, True, [prereq("a", 0.9, 3), prereq("c", 0.1, 1)]) == {"activity": "concept_support", "concept_id": None, "reason_code": "struggle_no_prerequisite_gap"}


def test_every_reason_code_has_an_english_reason():
    codes = {"prerequisites_strong", "minor_gap", "low_confidence", "significant_gap", "confirmed_gap", "gap_resolved", "struggle_prerequisite", "struggle_no_prerequisite_gap"}
    assert set(REASONS) == codes and all(REASONS[code] for code in codes)


def test_prerequisite_walk_bounded_to_depth_two():
    edges = [("a", "t"), ("b", "a"), ("c", "b"), ("d", "t"), ("b", "d"), ("t", "c")]
    walk = prerequisite_walk("t", edges)
    assert walk == [
        {"concept_id": "a", "depth": 1, "via": None},
        {"concept_id": "d", "depth": 1, "via": None},
        {"concept_id": "b", "depth": 2, "via": "a"},
    ]
    assert prerequisite_walk("x", edges) == []


def test_sub_concepts_nest_each_concept_once_per_top_level_parent():
    # Owner decision: a shared sub-concept (s1 is part of t and u) appears under every parent.
    concepts = ["t", "s1", "s2", "u", "x", "y"]
    nested = sub_concepts(concepts, [("s1", "t"), ("s2", "s1"), ("s1", "u"), ("x", "y"), ("y", "x")])
    assert nested == {"t": ["s1", "s2"], "u": ["s1", "s2"], "x": [], "y": []}
    assert sub_concepts(["a"], []) == {"a": []}
