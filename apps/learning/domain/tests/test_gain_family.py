"""Pins D22: learning_gain does not deduplicate attempts by family_id."""

from datetime import datetime, timezone

from apps.learning.domain import Attempt, learning_gain


def test_learning_gain_counts_same_family_retry_without_dedup():
    """Each learner retries the same family_id; the retry must count as latest.

    Hand calculation (5 learners, objective "obj-1", minimum_group=5, all family_id="fam-1"):
      - l1: False (t0) -> True  (t1)
      - l2: False (t0) -> True  (t1)
      - l3: False (t0) -> True  (t1)
      - l4: True  (t0) -> True  (t1)
      - l5: False (t0) -> False (t1)

    Without family dedup (reference / D22 behaviour):
      - All 5 learners have 2 unassisted boolean attempts (>= 2) -> suppressed=False, learners=5.
      - first_correct  = 1 (l4)             -> first_rate  = 100 * 1 / 5 = 20.0
      - latest_correct = 4 (l1, l2, l3, l4) -> latest_rate = 100 * 4 / 5 = 80.0

    With first-per-family dedup:
      - Each learner keeps only 1 attempt for "fam-1" (< 2), leaving 0 eligible learners
        (< minimum_group=5), so the objective would be suppressed instead of showing 20% -> 80%.
    """
    t0 = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
    t1 = datetime(2026, 1, 1, 11, 0, tzinfo=timezone.utc)

    pairs = [
        ("l1", False, True),
        ("l2", False, True),
        ("l3", False, True),
        ("l4", True, True),
        ("l5", False, False),
    ]
    attempts = [
        (
            learner_id,
            Attempt(
                is_correct=is_correct,
                objective_id="obj-1",
                occurred_at=occurred_at,
                assisted=False,
                family_id="fam-1",
            ),
        )
        for learner_id, first_ok, retry_ok in pairs
        for is_correct, occurred_at in ((first_ok, t0), (retry_ok, t1))
    ]

    assert learning_gain(attempts, minimum_group=5) == [
        {
            "objective_id": "obj-1",
            "suppressed": False,
            "learners": 5,
            "first_correct": 1,
            "latest_correct": 4,
            "first_rate": 20.0,
            "latest_rate": 80.0,
        }
    ]
