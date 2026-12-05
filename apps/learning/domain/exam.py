import math
from datetime import datetime, timezone

from .rounding import js_round

PRIOR = 0.2


def _days_left(date: str, now: datetime) -> int:
    midnight = datetime.fromisoformat(date).replace(tzinfo=timezone.utc)
    return math.ceil((midnight - now).total_seconds() / 86400)


def exam_readiness(
    exams: list[dict], states: list[dict], objectives: list[dict], now: datetime
) -> list[dict]:
    """Soft estimate of exam success, weighted by the instructor's concept weights.

    exams: {id, name, date, concepts: [{concept_id, weight, label}]};
    states: {objective_id, status, probability}; objectives: {objective_id, title}.
    """
    state_of = {s["objective_id"]: s for s in reversed(states)}
    title_of = {o["objective_id"]: o["title"] for o in reversed(objectives)}
    result = []
    for exam in exams:
        concepts = []
        for c in exam["concepts"]:
            objective_id = f"c:{c['concept_id']}"
            state = state_of.get(objective_id)
            title = title_of.get(objective_id)
            probability = state.get("probability") if state else None
            concepts.append(
                {
                    "concept_id": c["concept_id"],
                    "label": title if title is not None else c.get("label"),
                    "objective_id": objective_id if objective_id in title_of else None,
                    "weight": c["weight"],
                    "probability": PRIOR if probability is None else probability,
                    "assessed": bool(state) and state["status"] != "unassessed",
                }
            )
        total = sum(c["weight"] for c in concepts) or 1
        raw = sum(c["weight"] * c["probability"] for c in concepts) / total
        assessed_share = sum(c["weight"] for c in concepts if c["assessed"]) / total
        days_left = _days_left(exam["date"], now)
        costliest = sorted(
            concepts, key=lambda c: -(c["weight"] * (1 - c["probability"]))
        )[:4]
        weak = sum(1 for c in concepts if c["probability"] < 0.85)
        result.append(
            {
                "exam_id": exam["id"],
                "name": exam["name"],
                "date": exam["date"],
                "days_left": days_left,
                "about": min(95, max(5, js_round(raw * 100 / 5) * 5)),
                "assessed_share": js_round(assessed_share * 100),
                "costliest": costliest,
                "suggested_minutes_per_day": (
                    min(60, max(10, js_round(weak * 20 / days_left / 5) * 5))
                    if days_left > 0
                    else None
                ),
                "concepts": len(concepts),
            }
        )
    return result
