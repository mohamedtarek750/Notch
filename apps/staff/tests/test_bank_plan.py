"""Question plans must match the plan the reference `planItems` builds, or the engine refuses the
job as stale_source. The reference parses settings with a zod schema, so its key order is fixed
(choice, critique, open, transfer / easy, medium, hard); Postgres jsonb returns keys in a different
order (open, choice, critique, transfer / easy, hard, medium). The expected plans below were taken
from the reference `planItems(bankSettings.parse(settings), offset)` with the jsonb-ordered input
(see engine/test/question-bank-plan.test.ts, which checks the same table against the reference)."""

import json

import pytest

from apps.staff.bank import concept_plan

# The settings every retried concept on the hosted site used, in the order jsonb returns them.
LIVE_KINDS = {"open": 0, "choice": 3, "critique": 1, "transfer": 0}
LIVE_LEVELS = {"easy": 1, "hard": 1, "medium": 2}

CASES = [
    (LIVE_KINDS, LIVE_LEVELS, 3, 0, ["choice/easy", "choice/medium", "critique/hard"]),
    (LIVE_KINDS, LIVE_LEVELS, 3, 1, ["choice/medium", "choice/hard", "critique/easy"]),
    (LIVE_KINDS, LIVE_LEVELS, 3, 2, ["choice/hard", "choice/easy", "critique/medium"]),
    # A retry after a partial result asks only for the missing slots.
    (LIVE_KINDS, LIVE_LEVELS, 2, 1, ["choice/medium", "choice/easy"]),
    (LIVE_KINDS, LIVE_LEVELS, 1, 0, ["choice/medium"]),
    ({"open": 0, "choice": 2, "critique": 1, "transfer": 1}, {"easy": 1, "hard": 1, "medium": 1}, 4, 0,
     ["choice/easy", "choice/easy", "critique/medium", "transfer/hard"]),
    ({"open": 0, "choice": 2, "critique": 1, "transfer": 1}, {"easy": 1, "hard": 1, "medium": 1}, 4, 1,
     ["choice/easy", "choice/medium", "critique/hard", "transfer/easy"]),
    ({"open": 0, "choice": 1, "critique": 1, "transfer": 1}, {"easy": 2, "hard": 2, "medium": 1}, 2, 1,
     ["choice/hard", "critique/easy"]),
]


def stored(kinds, difficulty, per_concept):
    """Settings as they come back from a jsonb column."""
    return json.loads(json.dumps({"kinds": kinds, "difficulty": difficulty, "perConcept": per_concept}))


@pytest.mark.parametrize(("kinds", "difficulty", "per_concept", "offset", "expected"), CASES)
def test_plan_from_stored_settings_matches_the_reference(kinds, difficulty, per_concept, offset, expected):
    plan = concept_plan("c1", stored(kinds, difficulty, per_concept), offset)
    assert [f"{row['kind']}/{row['difficulty']}" for row in plan] == expected
    assert {row["objective_id"] for row in plan} == {"c1"}


@pytest.mark.parametrize(("kinds", "difficulty", "per_concept", "offset", "expected"), CASES)
def test_plan_does_not_depend_on_key_order(kinds, difficulty, per_concept, offset, expected):
    reordered = stored(dict(reversed(kinds.items())), dict(reversed(difficulty.items())), per_concept)
    assert concept_plan("c1", reordered, offset) == concept_plan("c1", stored(kinds, difficulty, per_concept), offset)
