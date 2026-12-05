from datetime import datetime

from .attempt import Attempt


def learning_gain(
    attempts: list[tuple[str, Attempt]], minimum_group: int = 5
) -> list[dict]:
    """First-vs-latest correctness per objective for a cohort.

    Items are (learner_id, attempt); learner_id is an opaque pseudonymous grouping key and
    is never returned. Assisted attempts and unknown outcomes are skipped. Objectives with
    fewer than `minimum_group` learners holding two or more attempts are suppressed.
    """
    groups: dict[str, dict[str, list[tuple[bool, datetime]]]] = {}
    for learner, a in attempts:
        if a.assisted or not isinstance(a.is_correct, bool):
            continue
        groups.setdefault(a.objective_id, {}).setdefault(learner, []).append(
            (a.is_correct, a.occurred_at)
        )
    result = []
    for objective, learners in groups.items():
        pairs = [sorted(rows, key=lambda r: r[1]) for rows in learners.values()]
        pairs = [rows for rows in pairs if len(rows) >= 2]
        if len(pairs) < minimum_group:
            result.append(
                {
                    "objective_id": objective,
                    "suppressed": True,
                    "minimum_group_size": minimum_group,
                }
            )
            continue
        first = sum(1 for rows in pairs if rows[0][0])
        latest = sum(1 for rows in pairs if rows[-1][0])
        result.append(
            {
                "objective_id": objective,
                "suppressed": False,
                "learners": len(pairs),
                "first_correct": first,
                "latest_correct": latest,
                "first_rate": 100 * first / len(pairs),
                "latest_rate": 100 * latest / len(pairs),
            }
        )
    return result
