"""Phase 5 diagnosis episodes: the provisional, configurable outcome policy. Pure.

APPROVED_DECISIONS §1: durable episodes end CONFIRMED, CLEARED or INCONCLUSIVE; missing evidence never
confirms; two-level limit; advisory override. The exact evidence requirements, stopping and
tie-breaking are *pending academic policy*, so this module adds **no new cutoff**: a stage decides only
through the approved D43 warning levels (`warning_level`, `MIN_EVIDENCE`) of the prerequisite, and only
after at least one independent (unassisted) answer bound to that stage. Everything else is inconclusive
or still collecting. The unresolved parameters are listed in `UNRESOLVED` and in the Phase 5 handover.
"""

from dataclasses import dataclass

from apps.learning.domain.evidence import MAX_PREREQ_DEPTH, warning_level

DIAGNOSING, REMEDIATING, REASSESSING, CLOSED = "diagnosing", "remediating", "reassessing", "closed"
STAGES = (DIAGNOSING, REMEDIATING, REASSESSING, CLOSED)
CONFIRMED, CLEARED, INCONCLUSIVE = "confirmed", "cleared", "inconclusive"
NOT_CLEARED = "not_cleared"
LEARNER_EXIT, RELEASE_CHANGED = "learner_exit", "release_changed"

UNRESOLVED = (
    "minimum number of episode-bound answers per stage beyond one independent answer",
    "maximum number of items per stage (today bounded only by the approved pool and D43 MIN_EVIDENCE)",
    "whether outcomes should weigh only episode-bound evidence instead of the operational estimate",
    "tie-breaking between equally weak prerequisites (today: existing weakest-first order)",
    "how many reassessment rounds are offered before advising other support",
)


@dataclass(frozen=True)
class DiagnosisPolicy:
    version: str = "d43-provisional-1"
    # A stage needs this many independent answers bound to it before any outcome. 1 is structural
    # ("evidence was collected in this episode"), not an academic threshold.
    min_stage_answers: int = 1
    max_depth: int = MAX_PREREQ_DEPTH


POLICY = DiagnosisPolicy()


@dataclass(frozen=True)
class StageEvidence:
    """Answers bound to the current stage, and the prerequisite's operational estimate after them."""
    independent_answers: int
    p_mastery: float
    n_evidence: int
    exhausted: bool


def decide(evidence: StageEvidence, policy: DiagnosisPolicy = POLICY) -> str | None:
    """CONFIRMED, CLEARED, INCONCLUSIVE, or None while evidence is still being collected.

    Missing evidence never confirms: with too few stage answers or a low-confidence estimate the
    result is None, or INCONCLUSIVE once no unseen approved item remains.
    """
    if evidence.independent_answers >= policy.min_stage_answers:
        level = warning_level(evidence.p_mastery, evidence.n_evidence)
        if level == "significant":
            return CONFIRMED
        if level in (None, "minor"):
            return CLEARED
    return INCONCLUSIVE if evidence.exhausted else None


@dataclass(frozen=True)
class Transition:
    stage: str
    outcome: str | None
    reassessment: str | None


def advance(stage: str, outcome: str | None, reassessment: str | None, evidence: StageEvidence,
            policy: DiagnosisPolicy = POLICY) -> Transition:
    """The next lifecycle state after evaluating the current stage. Remediation itself never decides."""
    same = Transition(stage, outcome, reassessment)
    if stage == DIAGNOSING:
        result = decide(evidence, policy)
        if result is None:
            return same
        return Transition(REMEDIATING if result == CONFIRMED else CLOSED, result, None)
    if stage == REASSESSING:
        result = decide(evidence, policy)
        if result is None:
            return same
        if result == CLEARED:
            return Transition(CLOSED, outcome, CLEARED)
        if result == CONFIRMED:
            return Transition(REMEDIATING, outcome, NOT_CLEARED)
        return Transition(CLOSED, outcome, INCONCLUSIVE)
    return same


def nesting_error(parent_depth: int | None, parent_closed: bool, prerequisite: str, direct_of_parent: set[str],
                  ancestors: set[str], policy: DiagnosisPolicy = POLICY) -> str | None:
    """Why a nested episode may not start, else None. Enforces the two-level limit and refuses cycles."""
    if parent_depth is None:
        return None
    if parent_closed:
        return "The parent check has ended."
    if parent_depth + 1 > policy.max_depth:
        return "Checks are limited to two levels."
    if prerequisite in ancestors:
        return "This concept is already being checked."
    if prerequisite not in direct_of_parent:
        return "Not a direct prerequisite of the concept being checked."
    return None


def gap_sets(episodes) -> tuple[set[str], set[str]]:
    """(diagnosed, confirmed) prerequisite concepts for one target from its episodes, newest last.

    confirmed: the latest episode confirmed a gap that no reassessment has cleared. diagnosed: any
    episode exists. A generic later answer outside an episode never counts.
    """
    latest = {}
    for episode in episodes:
        latest[episode["prerequisite"]] = episode
    diagnosed = set(latest)
    confirmed = {p for p, e in latest.items() if e["outcome"] == CONFIRMED and e["reassessment"] != CLEARED}
    return diagnosed, confirmed
