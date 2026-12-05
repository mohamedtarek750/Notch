"""D43 evidence bands, prerequisite warning levels and the learning-page rules. Pure.

`n_evidence` is `derive_objective(...)["independent_families"]` and `p_mastery` its
`mastery_probability`. Learning is never blocked: every rule only recommends.
"""

SIGNIFICANT_BELOW = 0.5
MINOR_BELOW = 0.7
MIN_EVIDENCE = 3
MAX_PREREQ_DEPTH = 2
STRUGGLE_MISSES = 2

LEVEL_RANK = {"low_confidence": 1, "minor": 2, "significant": 3}

REASONS = {
    "prerequisites_strong": "Your prerequisites for this concept look strong.",
    "minor_gap": "A prerequisite is still developing, so continue with extra support.",
    "low_confidence": "There is not enough evidence on some prerequisites yet; keep learning while more is collected.",
    "significant_gap": "A prerequisite shows a significant gap, so a short check on it is suggested first.",
    "confirmed_gap": "The check confirmed a gap in a prerequisite, so practise that prerequisite first.",
    "gap_resolved": "The earlier prerequisite gap is resolved, so continue with the original concept.",
    "struggle_prerequisite": "Several independent misses here may come from a weak prerequisite, so practise it briefly.",
    "struggle_no_prerequisite_gap": "Several independent misses here while the prerequisites look fine, so try the concept presented another way.",
}

_ACTION_OF_LEVEL = {
    "minor": ("learn_with_support", "minor_gap"),
    "low_confidence": ("collect_evidence", "low_confidence"),
    None: ("proceed", "prerequisites_strong"),
}


def evidence_band(n_evidence: int, status: str) -> str:
    """D43(3): never `mastered` below MIN_EVIDENCE independent attempts."""
    if n_evidence == 0:
        return "not_assessed"
    if n_evidence < MIN_EVIDENCE:
        return "insufficient_evidence"
    return "mastered" if status == "secure" else "developing"


def warning_level(p_mastery: float, n_evidence: int) -> str | None:
    """D43(3) warning for one prerequisite; low confidence wins below MIN_EVIDENCE."""
    if n_evidence < MIN_EVIDENCE:
        return "low_confidence"
    if p_mastery < SIGNIFICANT_BELOW:
        return "significant"
    if p_mastery < MINOR_BELOW:
        return "minor"
    return None


def highest_level(levels) -> str | None:
    ranked = [level for level in levels if level]
    return max(ranked, key=LEVEL_RANK.__getitem__) if ranked else None


def _weakest(prerequisites: list[dict]) -> dict:
    return min(prerequisites, key=lambda p: (p["p_mastery"], p["depth"], p["concept_id"]))


def recommend(prerequisites: list[dict], diagnosed: set[str], confirmed: set[str]) -> dict:
    """Recommended action for a target from its prerequisites (depth already bounded).

    prerequisites: {concept_id, p_mastery, depth, warning_level}; diagnosed: prerequisite
    concepts with a `diagnostic_started` warning for this target; confirmed: those of them
    answered at least once after that event.
    """
    significant = [p for p in prerequisites if p["warning_level"] == "significant"]
    if significant:
        weakest = _weakest(significant)["concept_id"]
        if weakest in confirmed:
            return {"action": "remediate", "target": weakest, "reason_code": "confirmed_gap"}
        return {"action": "diagnostic_first", "target": weakest, "reason_code": "significant_gap"}
    action, reason_code = _ACTION_OF_LEVEL[highest_level(p["warning_level"] for p in prerequisites)]
    # Resolved only once the checked prerequisite has enough evidence and no longer warns low.
    if diagnosed & {p["concept_id"] for p in prerequisites if p["warning_level"] in (None, "minor")}:
        reason_code = "gap_resolved"
    return {"action": action, "target": None, "reason_code": reason_code}


def is_struggling(state: dict) -> bool:
    """Same evidence rule as the staff `stuck` risk: developing with repeated independent misses."""
    misses = state["independent_families"] - state["correct_families"]
    return state["status"] == "developing" and misses >= STRUGGLE_MISSES


def next_activity(readiness: dict, struggling: bool, prerequisites: list[dict]) -> dict:
    """Activity for the learner; concept_id None means the original target.

    `concept_support` is a re-presentation of the target itself (the API names it).
    """
    if readiness["action"] == "diagnostic_first":
        return {"activity": "prerequisite_check", "concept_id": readiness["target"], "reason_code": readiness["reason_code"]}
    if readiness["action"] == "remediate":
        return {"activity": "remediation", "concept_id": readiness["target"], "reason_code": readiness["reason_code"]}
    if struggling:
        weak = [p for p in prerequisites if p["warning_level"] in ("significant", "minor")]
        if weak:
            return {"activity": "prerequisite_check", "concept_id": _weakest(weak)["concept_id"], "reason_code": "struggle_prerequisite"}
        return {"activity": "concept_support", "concept_id": None, "reason_code": "struggle_no_prerequisite_gap"}
    return {"activity": "practice", "concept_id": None, "reason_code": readiness["reason_code"]}
