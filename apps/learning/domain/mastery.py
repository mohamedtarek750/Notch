from datetime import datetime, timedelta

from .attempt import Attempt
from .tracing import Tracer, baseline_trace

RECENT_WINDOW = timedelta(days=90)


def _independent_evidence(attempts: list[Attempt]) -> list[Attempt]:
    """Unassisted attempts with a known outcome; the first per family (input order), by time."""
    first_per_family: dict[str, Attempt] = {}
    for a in attempts:
        if not a.assisted and isinstance(a.is_correct, bool):
            first_per_family.setdefault(a.family_id, a)
    return sorted(first_per_family.values(), key=lambda a: a.occurred_at)


def derive_objective(
    attempts: list[Attempt], objective_id: str, now: datetime, *, tracer: Tracer = baseline_trace,
) -> dict:
    """Mastery state of one objective. Other objectives' attempts are ignored.

    Assisted attempts never count, and only the first unassisted attempt of each question
    family does. Attempts must be passed in the order they were recorded.
    """
    own = [a for a in attempts if a.objective_id == objective_id]
    evidence = _independent_evidence(own)
    recent = [a for a in evidence if now - a.occurred_at < RECENT_WINDOW]
    correct = sum(1 for a in recent if a.is_correct)
    estimate = tracer([a.is_correct for a in evidence if a.is_correct is not None])
    if not recent:
        status = "unassessed"
    elif len(recent) < 2:
        status = "developing"
    elif correct == len(recent):
        status = "secure"
    else:
        status = "developing"
    return {
        "status": status,
        "independent_families": len(recent),
        "correct_families": correct,
        "total_attempts": len(own),
        "assisted_attempts": sum(1 for a in own if a.assisted),
        "last_evidence_at": evidence[-1].occurred_at if evidence else None,
        "model": "independent-family-baseline-v1",
        "mastery_probability": estimate.mastery_probability,
        "tracer_version": estimate.model_version,
        "bkt_model": estimate.model_version,
        "bkt_probability": estimate.mastery_probability,
        "needs_probe": not recent or any(not a.is_correct for a in recent),
        "evidence_type": "first-unassisted-per-family",
    }


def target_difficulty(state: dict | None = None) -> str:
    """Difficulty to serve next, from independent evidence only."""
    if not state or not state.get("independent_families"):
        return "easy"
    if state.get("status") == "secure":
        return "hard"
    return "medium" if (state.get("correct_families") or 0) > 0 else "easy"
