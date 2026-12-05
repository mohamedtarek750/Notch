"""Synthetic-only observational effectiveness. Person 1 supplies outcome eligibility."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from enum import StrEnum
from typing import Literal
from uuid import UUID

from apps.learning.personalization import ObjectiveRef, Presentation
from apps.learning.presentation_ranking import BlockReference, ProfileSignals, Signal

EXPOSURE_VERSION = "fixture-exposure-v1"


@dataclass(frozen=True)
class Exposure:
    exposure_id: str
    learner: UUID
    session: UUID
    objective: ObjectiveRef
    concept: str
    experience_revision: int
    block: BlockReference
    presentation: Presentation
    comparison_group: str
    position: int
    instance: str | None = None
    instructional_assistance: bool = False
    version: str = field(default=EXPOSURE_VERSION, init=False)
    fixture_only: bool = field(default=True, init=False)


class Evidence(StrEnum):
    INDEPENDENT = "independent"
    ASSISTED = "assisted"
    REPEATED_FAMILY = "repeated_family"
    INELIGIBLE = "ineligible"
    MISSING = "missing"


@dataclass(frozen=True)
class AcademicOutcome:
    """Projected Person 1 decision and comparison metadata, never an answer payload."""

    outcome_id: str
    delivery_ref: str
    learner: UUID
    session: UUID
    objective: ObjectiveRef
    family: str
    position: int
    evidence: Evidence
    correct: bool | None
    comparison_group: str | None


class Attribution(StrEnum):
    ASSOCIATED = "associated"
    AMBIGUOUS = "ambiguous"
    NO_PRIOR_EXPOSURE = "no_prior_exposure"
    ALREADY_ASSOCIATED = "already_associated"
    STALE_RELEASE = "stale_release"
    REVOKED = "revoked"
    INCOMPARABLE = "incomparable"
    ASSISTED = "assisted"
    REPEATED_FAMILY = "repeated_family"
    INELIGIBLE = "ineligible"
    MISSING = "missing"


@dataclass(frozen=True)
class Association:
    outcome: AcademicOutcome
    status: Attribution
    exposures: tuple[Exposure, ...] = ()


class Engagement(StrEnum):
    COMPLETED = "completed"
    PRESENTATION_SELECTED = "presentation_selected"
    ALTERNATIVE_REQUESTED = "alternative_requested"


@dataclass(frozen=True)
class EngagementObservation:
    observation_id: str
    exposure_id: str
    kind: Engagement


@dataclass(frozen=True)
class SubjectiveFeedback:
    feedback_id: str
    exposure_id: str
    usefulness: Literal["useful", "not_useful"]


@dataclass(frozen=True)
class Evaluation:
    academic: tuple[Association, ...]
    engagement: tuple[EngagementObservation, ...]
    subjective: tuple[SubjectiveFeedback, ...]


def _unique[T](records: Iterable[T], key) -> tuple[T, ...]:
    seen = {}
    for record in records:
        identity = key(record)
        if identity in seen and record != seen[identity]:
            raise ValueError("Conflicting fixture evidence identifier")
        seen[identity] = record
    return tuple(seen.values())


def evaluate(
    exposures: Iterable[Exposure],
    outcomes: Iterable[AcademicOutcome],
    *,
    learner: UUID,
    authorized: Mapping[ObjectiveRef, frozenset[BlockReference]],
    engagement: Iterable[EngagementObservation] = (),
    subjective: Iterable[SubjectiveFeedback] = (),
) -> Evaluation:
    """Associate one exposure per checkpoint at most. Ambiguous sequences remain unscored."""
    history = _unique(
        (row for row in exposures if row.learner == learner),
        lambda row: row.exposure_id,
    )
    outcomes = _unique(
        (row for row in outcomes if row.learner == learner), lambda row: row.outcome_id
    )
    # A delivery is a second stable identity. Equivalent retries do not contribute twice.
    unique_deliveries = {}
    for row in sorted(outcomes, key=lambda row: row.outcome_id):
        prior = unique_deliveries.get(row.delivery_ref)
        if prior and prior != replace(row, outcome_id=prior.outcome_id):
            raise ValueError("Conflicting fixture outcomes for one delivery")
        unique_deliveries[row.delivery_ref] = row
    ordered = sorted(
        unique_deliveries.values(), key=lambda row: (row.position, row.outcome_id)
    )
    families = set()
    credited = set()
    academic = []
    for outcome in ordered:
        family = (
            outcome.objective.course_id,
            outcome.objective.objective_id,
            outcome.family,
        )
        if outcome.evidence is not Evidence.INDEPENDENT:
            association = Association(outcome, Attribution(outcome.evidence.value))
        elif type(outcome.correct) is not bool:
            association = Association(outcome, Attribution.MISSING)
        elif family in families:
            association = Association(outcome, Attribution.REPEATED_FAMILY)
        else:
            families.add(family)
            association = _associate(outcome, history, authorized, credited)
            if association.status is Attribution.ASSOCIATED:
                credited.add(association.exposures[0].exposure_id)
        academic.append(association)
    permitted_ids = {
        row.exposure_id
        for row in history
        if row.block in authorized.get(row.objective, ())
    }
    return Evaluation(
        tuple(academic),
        _unique(
            (row for row in engagement if row.exposure_id in permitted_ids),
            lambda row: row.observation_id,
        ),
        _unique(
            (row for row in subjective if row.exposure_id in permitted_ids),
            lambda row: row.feedback_id,
        ),
    )


def _associate(outcome, exposures, authorized, credited) -> Association:
    if outcome.objective not in authorized:
        return Association(outcome, Attribution.STALE_RELEASE)
    prior = tuple(
        sorted(
            (
                row
                for row in exposures
                if row.session == outcome.session
                and row.objective == outcome.objective
                and row.position < outcome.position
            ),
            key=lambda row: (row.position, row.exposure_id),
        )
    )
    if not prior:
        return Association(outcome, Attribution.NO_PRIOR_EXPOSURE)
    if any(row.block not in authorized[outcome.objective] for row in prior):
        return Association(outcome, Attribution.REVOKED, prior)
    if len(prior) > 1:
        return Association(outcome, Attribution.AMBIGUOUS, prior)
    exposure = prior[0]
    if exposure.instructional_assistance:
        return Association(outcome, Attribution.ASSISTED, prior)
    if (
        not outcome.comparison_group
        or outcome.comparison_group != exposure.comparison_group
    ):
        return Association(outcome, Attribution.INCOMPARABLE, prior)
    if exposure.exposure_id in credited:
        return Association(outcome, Attribution.ALREADY_ASSOCIATED, prior)
    return Association(outcome, Attribution.ASSOCIATED, prior)


@dataclass(frozen=True)
class EffectivenessPolicy:
    version: str = "development-effectiveness-v1"
    minimum_count: int = 2
    full_reliability_count: int = 4

    def __post_init__(self):
        if (
            not self.version
            or type(self.minimum_count) is not int
            or type(self.full_reliability_count) is not int
            or not 1 <= self.minimum_count <= self.full_reliability_count
        ):
            raise ValueError("Invalid effectiveness policy")


@dataclass(frozen=True)
class Estimate:
    policy_version: str
    positive: int
    negative: int
    effectiveness: float | None
    reliability: float | None

    @property
    def sample(self) -> int:
        return self.positive + self.negative

    def signal(self) -> Signal | None:
        if self.effectiveness is None or self.reliability is None:
            return None
        return Signal(self.effectiveness, self.reliability)


def estimate(results: Iterable[Association], policy=EffectivenessPolicy()) -> Estimate:
    unique = _unique(
        (row for row in results if row.status is Attribution.ASSOCIATED),
        lambda row: row.outcome.delivery_ref,
    )
    positive = sum(row.outcome.correct is True for row in unique)
    count = len(unique)
    return Estimate(
        policy.version,
        positive,
        count - positive,
        positive / count if count >= policy.minimum_count else None,
        min(1, count / policy.full_reliability_count) if count else None,
    )


@dataclass(frozen=True)
class EffectivenessProfile:
    concept: Mapping[Presentation, Estimate]
    course: Mapping[Presentation, Estimate]
    global_relevant: Mapping[Presentation, Estimate]

    def ranking_signals(self, objective: ObjectiveRef, concept: str) -> ProfileSignals:
        def signals(estimates):
            return {
                key: signal
                for key, value in estimates.items()
                if (signal := value.signal()) is not None
            }

        return ProfileSignals(
            effectiveness_concepts={
                (objective.course_id, concept): signals(self.concept)
            },
            effectiveness_courses={objective.course_id: signals(self.course)},
            effectiveness_global=signals(self.global_relevant),
        )


def build_effectiveness_profile(
    evaluation: Evaluation,
    *,
    objective: ObjectiveRef,
    comparison_group: str,
    relevant_global_courses: frozenset[str] = frozenset(),
    policy=EffectivenessPolicy(),
) -> EffectivenessProfile:
    """Only explicit course compatibility permits global fallback across subjects."""
    by_concept, by_course, by_global = {}, {}, {}
    for row in evaluation.academic:
        if (
            row.status is not Attribution.ASSOCIATED
            or row.outcome.comparison_group != comparison_group
        ):
            continue
        exposure = row.exposures[0]
        course = exposure.objective.course_id
        if exposure.objective == objective:
            by_concept.setdefault(exposure.presentation, []).append(row)
        if course == objective.course_id:
            by_course.setdefault(exposure.presentation, []).append(row)
        if course in relevant_global_courses:
            by_global.setdefault(exposure.presentation, []).append(row)
    return EffectivenessProfile(
        *(
            {
                presentation: estimate(rows, policy)
                for presentation, rows in group.items()
            }
            for group in (by_concept, by_course, by_global)
        )
    )
