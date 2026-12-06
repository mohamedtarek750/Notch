"""Phase 5 provisional diagnosis policy: deterministic examples for every outcome and rule."""

import pytest

from apps.learning.domain import diagnosis as d
from apps.learning.domain.evidence import MIN_EVIDENCE


def ev(answers=1, p=0.9, n=MIN_EVIDENCE, exhausted=False):
    return d.StageEvidence(answers, p, n, exhausted)


@pytest.mark.parametrize("evidence, expected", [
    (ev(p=0.2), d.CONFIRMED),                           # significant D43 gap after a stage answer
    (ev(p=0.9), d.CLEARED),                             # no warning
    (ev(p=0.6), d.CLEARED),                             # minor is not a gap to confirm
    (ev(p=0.2, n=MIN_EVIDENCE - 1), None),              # low confidence: keep collecting
    (ev(p=0.2, n=MIN_EVIDENCE - 1, exhausted=True), d.INCONCLUSIVE),
    (ev(answers=0, p=0.2), None),                       # history alone never decides a stage
    (ev(answers=0, p=0.2, exhausted=True), d.INCONCLUSIVE),  # missing evidence never confirms
])
def test_decide(evidence, expected):
    assert d.decide(evidence) == expected


def test_diagnosing_transitions():
    assert d.advance(d.DIAGNOSING, None, None, ev(p=0.2)) == d.Transition(d.REMEDIATING, d.CONFIRMED, None)
    assert d.advance(d.DIAGNOSING, None, None, ev(p=0.9)) == d.Transition(d.CLOSED, d.CLEARED, None)
    assert d.advance(d.DIAGNOSING, None, None, ev(answers=0, exhausted=True)) == d.Transition(d.CLOSED, d.INCONCLUSIVE, None)
    assert d.advance(d.DIAGNOSING, None, None, ev(answers=0)) == d.Transition(d.DIAGNOSING, None, None)


def test_reassessment_keeps_the_diagnosis_outcome():
    assert d.advance(d.REASSESSING, d.CONFIRMED, None, ev(p=0.9)) == d.Transition(d.CLOSED, d.CONFIRMED, d.CLEARED)
    assert d.advance(d.REASSESSING, d.CONFIRMED, None, ev(p=0.2)) == d.Transition(d.REMEDIATING, d.CONFIRMED, d.NOT_CLEARED)
    assert d.advance(d.REASSESSING, d.CONFIRMED, None, ev(answers=0, exhausted=True)) == d.Transition(d.CLOSED, d.CONFIRMED, d.INCONCLUSIVE)


def test_remediation_never_decides():
    assert d.advance(d.REMEDIATING, d.CONFIRMED, None, ev(p=0.99)) == d.Transition(d.REMEDIATING, d.CONFIRMED, None)


def test_two_level_limit_and_cycles():
    assert d.nesting_error(None, False, "B", set(), set()) is None
    assert d.nesting_error(1, False, "B", {"B"}, {"T", "A"}) is None
    assert d.nesting_error(2, False, "C", {"C"}, {"T", "B"}) == "Checks are limited to two levels."
    assert d.nesting_error(1, True, "B", {"B"}, {"T", "A"}) == "The parent check has ended."
    assert d.nesting_error(1, False, "T", {"T"}, {"T", "A"}) == "This concept is already being checked."
    assert d.nesting_error(1, False, "X", {"B"}, {"T", "A"}) == "Not a direct prerequisite of the concept being checked."


def test_gap_sets_use_only_the_latest_episode_outcome():
    episodes = [
        {"prerequisite": "A", "outcome": d.CONFIRMED, "reassessment": None},
        {"prerequisite": "B", "outcome": d.CONFIRMED, "reassessment": d.CLEARED},
        {"prerequisite": "C", "outcome": None, "reassessment": None},
        {"prerequisite": "D", "outcome": d.CONFIRMED, "reassessment": None},
        {"prerequisite": "D", "outcome": d.INCONCLUSIVE, "reassessment": None},
    ]
    assert d.gap_sets(episodes) == ({"A", "B", "C", "D"}, {"A"})


def test_policy_documents_unresolved_parameters():
    assert d.POLICY.min_stage_answers == 1 and d.POLICY.max_depth == 2
    assert len(d.UNRESOLVED) >= 4
