"""Fixture-only presentation ranking after the shared Phase 1 academic gates."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from fractions import Fraction
from types import MappingProxyType

from apps.learning.learning_blocks import Accessibility, BlockKind, block_definition
from apps.learning.personalization import (
    ContentCandidate,
    ObjectiveRef,
    PersonalizationContext,
    Presentation,
    candidate_contract_reason,
)

PRESENTATIONS = ("short", "detailed", "steps", "example")
ASSESSED_BANDS = ("insufficient_evidence", "developing", "mastered")


def _unit_interval(value: float) -> bool:
    return type(value) in (float, int) and 0 <= value <= 1


@dataclass(frozen=True)
class Signal:
    suitability: float
    reliability: float = 1

    def __post_init__(self):
        if not _unit_interval(self.suitability) or not _unit_interval(self.reliability):
            raise ValueError(
                "Suitability and reliability must be finite numbers in [0, 1]"
            )


class Criterion(StrEnum):
    ACADEMIC = "academic"
    KNOWLEDGE = "knowledge"
    EFFECTIVENESS = "effectiveness"
    EXPLICIT = "explicit_preference"
    OBSERVED = "observed_preference"


@dataclass(frozen=True)
class RankingPolicy:
    version: str
    weights: Mapping[Criterion, float]
    minimum_reliability: float = 0.5
    minimum_academic_suitability: float = 0.5
    default_order: tuple[Presentation, ...] = ("detailed", "steps", "example", "short")

    def __post_init__(self):
        if not self.version or self.weights.keys() != set(Criterion):
            raise ValueError("A version and every criterion weight are required")
        if (
            not all(_unit_interval(weight) for weight in self.weights.values())
            or not any(self.weights.values())
            or not _unit_interval(self.minimum_reliability)
            or not _unit_interval(self.minimum_academic_suitability)
        ):
            raise ValueError("Invalid weights or reliability threshold")
        if len(self.default_order) != len(PRESENTATIONS) or set(
            self.default_order
        ) != set(PRESENTATIONS):
            raise ValueError("Default order must list each presentation once")
        object.__setattr__(self, "weights", MappingProxyType(dict(self.weights)))


DEVELOPMENT_RANKING = RankingPolicy(
    "development-ranking-v1",
    {
        Criterion.ACADEMIC: 0.30,
        Criterion.KNOWLEDGE: 0.25,
        Criterion.EFFECTIVENESS: 0.20,
        Criterion.EXPLICIT: 0.15,
        Criterion.OBSERVED: 0.10,
    },
)


@dataclass(frozen=True)
class ProfileSignals:
    """Synthetic inputs for one context's learner. No historical data is collected here."""

    observed_global: Mapping[Presentation, Signal] = field(default_factory=dict)
    observed_courses: Mapping[str, Mapping[Presentation, Signal]] = field(
        default_factory=dict
    )
    observed_concepts: Mapping[tuple[str, str], Mapping[Presentation, Signal]] = field(
        default_factory=dict
    )
    effectiveness_global: Mapping[Presentation, Signal] = field(default_factory=dict)
    effectiveness_courses: Mapping[str, Mapping[Presentation, Signal]] = field(
        default_factory=dict
    )
    effectiveness_concepts: Mapping[tuple[str, str], Mapping[Presentation, Signal]] = (
        field(default_factory=dict)
    )


class SignalScope(StrEnum):
    GLOBAL = "global"
    COURSE = "course"
    CONCEPT = "concept"


@dataclass(frozen=True)
class ScopedSignal:
    signal: Signal
    scope: SignalScope


def _reliable(signal: Signal | None, policy: RankingPolicy) -> bool:
    return (
        signal is not None
        and signal.reliability > 0
        and signal.reliability >= policy.minimum_reliability
    )


def _resolve(
    global_values: Mapping[Presentation, Signal],
    courses: Mapping[str, Mapping[Presentation, Signal]],
    concepts: Mapping[tuple[str, str], Mapping[Presentation, Signal]],
    context: PersonalizationContext,
    policy: RankingPolicy,
) -> Mapping[Presentation, ScopedSignal]:
    course = context.objective.course_id
    scopes = (
        (SignalScope.CONCEPT, concepts.get((course, context.knowledge.concept_id), {})),
        (SignalScope.COURSE, courses.get(course, {})),
        (SignalScope.GLOBAL, global_values),
    )
    return MappingProxyType(
        {
            presentation: match
            for presentation in PRESENTATIONS
            if (
                match := next(
                    (
                        ScopedSignal(values[presentation], scope)
                        for scope, values in scopes
                        if _reliable(values.get(presentation), policy)
                    ),
                    None,
                )
            )
            is not None
        }
    )


@dataclass(frozen=True)
class ResolvedProfile:
    explicit: Presentation | None
    preferred_presentations: frozenset[Presentation]
    temporary: Presentation | None
    observed: Mapping[Presentation, ScopedSignal]
    effectiveness: Mapping[Presentation, ScopedSignal]


def resolve_profile(
    context: PersonalizationContext,
    signals: ProfileSignals,
    policy: RankingPolicy = DEVELOPMENT_RANKING,
) -> ResolvedProfile:
    selected = context.preferences.onboarding.get("presentations")
    if isinstance(selected, list) and selected:
        explicit = None
        mapping = {"step_by_step": "steps", "worked_examples": "example", "short_summaries": "short"}
        preferred = frozenset(mapping[value] for value in selected if isinstance(value, str) and value in mapping)
    else:
        explicit = context.preferences.presentation
        preferred = frozenset()
    return ResolvedProfile(
        explicit,
        preferred,
        context.temporary_presentation if context.session_id is not None else None,
        _resolve(
            signals.observed_global,
            signals.observed_courses,
            signals.observed_concepts,
            context,
            policy,
        ),
        _resolve(
            signals.effectiveness_global,
            signals.effectiveness_courses,
            signals.effectiveness_concepts,
            context,
            policy,
        ),
    )


@dataclass(frozen=True)
class BlockReference:
    content_revision: str
    kind: BlockKind
    template_version: int


@dataclass(frozen=True)
class PresentationCandidate:
    content_revision: str
    content: ContentCandidate
    presentation: Presentation | None = None
    academic: Signal | None = None
    knowledge_by_band: Mapping[str, Signal] = field(default_factory=dict)
    guided: bool = False

    @property
    def reference(self) -> BlockReference:
        return BlockReference(
            self.content_revision, self.content.kind, self.content.version
        )


@dataclass(frozen=True)
class FixtureEligibility:
    """Authorized synthetic evidence and template support for a single fixture objective."""

    objective: ObjectiveRef
    evidence_ids: frozenset[str]
    supported_templates: Mapping[tuple[BlockKind, int], frozenset[Accessibility]]
    allowed_kinds: frozenset[BlockKind] = frozenset(BlockKind)
    required_accessibility: frozenset[Accessibility] = frozenset()
    require_guidance: bool = False

    def accepts(
        self, candidate: PresentationCandidate, context: PersonalizationContext
    ) -> bool:
        content = candidate.content
        if (
            not content.fixture_only
            or content.requires_model
            or self.objective != context.objective
            or not content.evidence_ids
            or not content.evidence_ids
            <= (self.evidence_ids & context.objective_evidence_ids)
            or candidate_contract_reason(self.objective, content, self.allowed_kinds)
            != "eligible"
        ):
            return False
        definition = block_definition(content.kind, content.version)
        assert definition is not None
        supported = self.supported_templates.get((content.kind, content.version))
        return (
            supported is not None
            and (definition.required_accessibility | self.required_accessibility)
            <= supported
            and (
                not self.require_guidance
                or candidate.guided
                or content.kind == BlockKind.PRACTICE_CHECKPOINT
            )
        )


class RankingReason(StrEnum):
    TEMPORARY_REQUEST = "temporary_request"
    WEIGHTED_SIGNALS = "weighted_signals"
    PEDAGOGICAL_DEFAULT = "pedagogical_default"


@dataclass(frozen=True)
class Contribution:
    criterion: Criterion
    signal: Signal
    normalized_weight: Fraction
    scope: SignalScope | None = None


@dataclass(frozen=True)
class RankedBlock:
    reference: BlockReference
    presentation: Presentation | None
    score: Fraction | None
    contributions: tuple[Contribution, ...]
    reason: RankingReason


@dataclass(frozen=True)
class FixtureRanking:
    context: PersonalizationContext
    policy_version: str
    blocks: tuple[RankedBlock, ...]


def _rank(
    candidate: PresentationCandidate,
    context: PersonalizationContext,
    profile: ResolvedProfile,
    policy: RankingPolicy,
) -> RankedBlock:
    presentation = candidate.presentation
    observed = profile.observed.get(presentation)
    effectiveness = profile.effectiveness.get(presentation)
    knowledge = context.knowledge
    knowledge_signal = None
    if (
        knowledge.mastery_estimate is not None
        and knowledge.evidence_band in ASSESSED_BANDS
    ):
        knowledge_signal = candidate.knowledge_by_band.get(knowledge.evidence_band)
    explicit_preference = bool(
        presentation
        and (presentation == profile.explicit or presentation in profile.preferred_presentations)
    )
    explicit = (
        Signal(int(explicit_preference))
        if presentation and (profile.explicit or profile.preferred_presentations)
        else None
    )
    signals = (
        (Criterion.ACADEMIC, candidate.academic, None),
        (Criterion.KNOWLEDGE, knowledge_signal, None),
        (
            Criterion.EFFECTIVENESS,
            effectiveness.signal if effectiveness else None,
            effectiveness.scope if effectiveness else None,
        ),
        (Criterion.EXPLICIT, explicit, SignalScope.GLOBAL if explicit else None),
        (
            Criterion.OBSERVED,
            observed.signal if observed else None,
            observed.scope if observed else None,
        ),
    )
    weighted = [
        (
            criterion,
            signal,
            Fraction(str(policy.weights[criterion]))
            * Fraction(str(signal.reliability)),
            scope,
        )
        for criterion, signal, scope in signals
        if _reliable(signal, policy) and policy.weights[criterion] > 0
    ]
    total = sum(weight for _, _, weight, _ in weighted)
    contributions = tuple(
        Contribution(criterion, signal, weight / total, scope)
        for criterion, signal, weight, scope in weighted
    )
    score = (
        sum(
            term.normalized_weight * Fraction(str(term.signal.suitability))
            for term in contributions
        )
        if contributions
        else None
    )
    if presentation is not None and presentation == profile.temporary:
        reason = RankingReason.TEMPORARY_REQUEST
    else:
        reason = (
            RankingReason.WEIGHTED_SIGNALS
            if contributions
            else RankingReason.PEDAGOGICAL_DEFAULT
        )
    return RankedBlock(candidate.reference, presentation, score, contributions, reason)


def rank_fixture_candidates(
    context: PersonalizationContext,
    candidates: tuple[PresentationCandidate, ...],
    eligibility: FixtureEligibility,
    signals: ProfileSignals,
    policy: RankingPolicy = DEVELOPMENT_RANKING,
) -> FixtureRanking:
    """Rank only Phase 1-compatible, authorized fixture candidates."""
    profile = resolve_profile(context, signals, policy)
    ranked = []
    seen = set()
    for candidate in candidates:
        if not eligibility.accepts(candidate, context):
            continue
        if (
            candidate.academic is not None
            and _reliable(candidate.academic, policy)
            and candidate.academic.suitability < policy.minimum_academic_suitability
        ):
            continue
        if not candidate.content_revision or candidate.reference in seen:
            raise ValueError("Eligible content must have a unique versioned reference")
        if (
            candidate.presentation is not None
            and candidate.presentation not in PRESENTATIONS
        ):
            raise ValueError("Unsupported presentation")
        seen.add(candidate.reference)
        ranked.append(_rank(candidate, context, profile, policy))
    ranked.sort(
        key=lambda block: (
            block.reason != RankingReason.TEMPORARY_REQUEST,
            block.score is None,
            -(block.score or Fraction(0)),
            policy.default_order.index(block.presentation)
            if block.presentation is not None
            else len(PRESENTATIONS),
            block.reference.content_revision,
            block.reference.kind,
            block.reference.template_version,
        )
    )
    return FixtureRanking(context, policy.version, tuple(ranked))
