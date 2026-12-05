"""Immutable learning content and current eligibility for the isolated development library."""

from collections.abc import Mapping
from dataclasses import dataclass, replace
from enum import StrEnum
from fractions import Fraction
from re import fullmatch
from typing import NamedTuple, Protocol

from apps.learning.learning_blocks import BlockKind, block_definition, calculate_recall
from apps.learning.personalization import (
    Approval,
    ContentCandidate,
    EligibilityReason,
    ObjectiveRef,
    PersonalizationContext,
    candidate_contract_reason,
)
from apps.learning.presentation_ranking import FixtureEligibility, PresentationCandidate


class Strategy(StrEnum):
    DIRECT = "direct"
    STEPS = "steps"
    ANALOGY = "analogy"
    REAL_WORLD = "real_world"
    WORKED_EXAMPLE = "worked_example"
    VISUAL = "visual"
    RECALL = "recall"
    GUIDED_EXERCISE = "guided_exercise"


class Level(StrEnum):
    LOW = "low"
    STANDARD = "standard"
    HIGH = "high"


STRATEGY_BLOCK = {
    Strategy.DIRECT: BlockKind.EXPLANATION,
    Strategy.STEPS: BlockKind.EXPLANATION,
    Strategy.ANALOGY: BlockKind.EXPLANATION,
    Strategy.REAL_WORLD: BlockKind.EXPLANATION,
    Strategy.WORKED_EXAMPLE: BlockKind.WORKED_EXAMPLE,
    Strategy.VISUAL: BlockKind.VISUAL_EXPLANATION,
    Strategy.RECALL: BlockKind.SIMULATION,
    Strategy.GUIDED_EXERCISE: BlockKind.GUIDED_EXERCISE,
}


@dataclass(frozen=True)
class PresentationSpec:
    strategy: Strategy
    complexity: Level = Level.STANDARD
    detail: Level = Level.STANDARD
    guidance: Level = Level.STANDARD

    def __post_init__(self):
        if not isinstance(self.strategy, Strategy) or not all(
            isinstance(level, Level)
            for level in (self.complexity, self.detail, self.guidance)
        ):
            raise ValueError("Invalid presentation metadata")


class SourceRevision(NamedTuple):
    material_version: str
    evidence_id: str


def valid_identifier(value: object) -> bool:
    return (
        isinstance(value, str)
        and fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,159}", value) is not None
    )


@dataclass(frozen=True)
class TextPayload:
    sections: tuple[str, ...]

    def __post_init__(self):
        object.__setattr__(self, "sections", tuple(self.sections))


@dataclass(frozen=True)
class VisualPayload:
    labels: tuple[str, ...]
    edges: tuple[tuple[int, int], ...]
    alternative: str

    def __post_init__(self):
        object.__setattr__(self, "labels", tuple(self.labels))
        object.__setattr__(self, "edges", tuple(tuple(edge) for edge in self.edges))


@dataclass(frozen=True)
class RecallPayload:
    tp: int
    fp: int
    fn: int
    tn: int

    def configuration(self) -> dict[str, int]:
        return {"tp": self.tp, "fp": self.fp, "fn": self.fn, "tn": self.tn}

    @property
    def recall(self) -> Fraction | None:
        return calculate_recall(self.configuration())


Payload = TextPayload | VisualPayload | RecallPayload


@dataclass(frozen=True)
class Provenance:
    generator: str
    contract_version: str
    request_key: str
    confidence: float | None = None

    def __post_init__(self):
        if self.confidence is not None and (
            type(self.confidence) not in (float, int) or not 0 <= self.confidence <= 1
        ):
            raise ValueError("Confidence must be unknown or a finite number in [0, 1]")


@dataclass(frozen=True)
class ContentRevision:
    content_id: str
    revision_id: str
    objective: ObjectiveRef
    kind: BlockKind
    template_id: str
    template_version: int
    presentation: PresentationSpec
    payload: Payload
    sources: tuple[SourceRevision, ...]
    approval_policy_version: str
    provenance: Provenance | None = None
    fixture_only: bool = True

    def __post_init__(self):
        object.__setattr__(self, "sources", tuple(self.sources))


class Consent(StrEnum):
    ACTIVE = "active"
    MISSING = "missing"
    WITHDRAWN = "withdrawn"


@dataclass(frozen=True)
class ContentScope:
    """Fresh fixture projection of the independent release, source and processing gates."""

    context: PersonalizationContext
    eligibility: FixtureEligibility
    display_sources: frozenset[SourceRevision]
    model_sources: frozenset[SourceRevision] = frozenset()
    consent: Consent = Consent.MISSING
    protected_exam: bool = False

    def allows_sources(
        self, sources: tuple[SourceRevision, ...], *, processing: bool
    ) -> bool:
        return (
            self.eligibility.objective == self.context.objective
            and bool(sources)
            and set(sources) <= self.display_sources
            and (not processing or set(sources) <= self.model_sources)
            and all(
                source.evidence_id
                in self.context.objective_evidence_ids & self.eligibility.evidence_ids
                for source in sources
            )
        )


class AcademicCheck(StrEnum):
    VERIFIED = "verified"
    REVIEW_REQUIRED = "review_required"


class ValidationIssue(StrEnum):
    STRUCTURE = "structure"
    TEMPLATE = "template"
    BOUNDS = "bounds"
    OBJECTIVE_RELEASE = "objective_release"
    SOURCE = "source"
    ACADEMIC = "academic"
    REVIEW_POLICY = "review_policy"
    CONSENT = "consent"
    PROTECTED_EXAM = "protected_exam"
    FIXTURE_BOUNDARY = "fixture_boundary"


@dataclass(frozen=True)
class Validation:
    issues: frozenset[ValidationIssue]
    academic: AcademicCheck
    policy_version: str = "development-validation-v1"

    @property
    def valid(self) -> bool:
        return not self.issues


@dataclass(frozen=True)
class ApprovalPolicy:
    """Versioned manual academic review. No automatic approval is authorized in Phase 3A."""

    version: str = "development-manual-review-v1"

    def __post_init__(self):
        if not valid_identifier(self.version):
            raise ValueError("An approval policy version is required")


@dataclass(frozen=True)
class RecallAdaptation:
    fields: frozenset[str]
    maximum_delta: int

    def __post_init__(self):
        object.__setattr__(self, "fields", frozenset(self.fields))
        if (
            not self.fields
            or not self.fields <= {"tp", "fp", "fn", "tn"}
            or type(self.maximum_delta) is not int
            or not 1 <= self.maximum_delta <= 1000
        ):
            raise ValueError("Invalid approved adaptation limits")


@dataclass(frozen=True)
class AcademicReview:
    """Decision from a trusted academic reviewer. A provider cannot submit this contract."""

    decision: Approval
    reviewer_ref: str
    policy_version: str
    adaptation: RecallAdaptation | None = None


@dataclass(frozen=True)
class StoredRevision:
    revision: ContentRevision
    validation: Validation
    review: AcademicReview | None = None
    retired: bool = False

    @property
    def approval(self) -> Approval:
        return self.review.decision if self.review else Approval.PENDING


class ContentRepository(Protocol):
    def revisions(self, objective: ObjectiveRef) -> tuple[StoredRevision, ...]: ...
    def add(
        self, revision: ContentRevision, scope: ContentScope, policy: ApprovalPolicy
    ) -> StoredRevision: ...
    def review(
        self,
        revision_id: str,
        review: AcademicReview,
        scope: ContentScope,
        policy: ApprovalPolicy,
    ) -> StoredRevision: ...
    def retire(self, revision_id: str) -> None: ...


def configuration_for(revision: ContentRevision) -> dict:
    if isinstance(revision.payload, RecallPayload):
        return revision.payload.configuration()
    key = {
        BlockKind.EXPLANATION: "explanation_ref",
        BlockKind.WORKED_EXAMPLE: "example_ref",
        BlockKind.VISUAL_EXPLANATION: "visual_ref",
        BlockKind.GUIDED_EXERCISE: "exercise_ref",
    }.get(revision.kind)
    return {key: revision.revision_id} if key else {}


def plain_text(value: object) -> bool:
    return (
        isinstance(value, str)
        and 0 < len(value.strip()) <= 1200
        and len(value) <= 1200
        and not any(
            marker in value.lower()
            for marker in ("<", ">", "```", "javascript:", "://")
        )
    )


def _valid_payload(revision: ContentRevision) -> bool:
    payload = revision.payload
    if revision.kind == BlockKind.SIMULATION:
        return isinstance(payload, RecallPayload) and all(
            type(value) is int for value in payload.configuration().values()
        )
    if revision.kind == BlockKind.VISUAL_EXPLANATION:
        return (
            isinstance(payload, VisualPayload)
            and 1 <= len(payload.labels) <= 8
            and all(plain_text(label) for label in payload.labels)
            and plain_text(payload.alternative)
            and len(payload.edges) <= 16
            and all(
                len(edge) == 2
                and all(
                    type(index) is int and 0 <= index < len(payload.labels)
                    for index in edge
                )
                for edge in payload.edges
            )
        )
    return (
        isinstance(payload, TextPayload)
        and 1 <= len(payload.sections) <= 8
        and all(map(plain_text, payload.sections))
    )


def validate_revision(
    revision: ContentRevision,
    scope: ContentScope,
    policy: ApprovalPolicy,
) -> Validation:
    issues = set()
    if (
        not valid_identifier(revision.content_id)
        or not valid_identifier(revision.revision_id)
        or not _valid_payload(revision)
        or any(
            not isinstance(source, SourceRevision)
            or not all(map(valid_identifier, source))
            for source in revision.sources
        )
    ):
        issues.add(ValidationIssue.STRUCTURE)
    definition = block_definition(revision.kind, revision.template_version)
    if (
        definition is None
        or not isinstance(revision.kind, BlockKind)
        or revision.template_id != revision.kind
        or STRATEGY_BLOCK.get(revision.presentation.strategy) != revision.kind
    ):
        issues.add(ValidationIssue.TEMPLATE)
    candidate = ContentCandidate(
        revision.objective,
        revision.kind,
        revision.template_version,
        configuration_for(revision),
        Approval.APPROVED,
        frozenset(
            source.evidence_id
            for source in revision.sources
            if isinstance(source, SourceRevision)
        ),
    )
    contract = candidate_contract_reason(
        scope.context.objective, candidate, scope.eligibility.allowed_kinds
    )
    if contract in (
        EligibilityReason.OBJECTIVE_MISMATCH,
        EligibilityReason.ACADEMIC_CONSTRAINT,
    ):
        issues.add(ValidationIssue.OBJECTIVE_RELEASE)
    if (
        definition is not None
        and not definition.accepts(candidate.configuration)
        and ValidationIssue.STRUCTURE not in issues
    ):
        issues.add(ValidationIssue.BOUNDS)
    if ValidationIssue.STRUCTURE not in issues and not scope.allows_sources(
        revision.sources, processing=revision.provenance is not None
    ):
        issues.add(ValidationIssue.SOURCE)
    if revision.approval_policy_version != policy.version:
        issues.add(ValidationIssue.REVIEW_POLICY)
    if revision.provenance is not None and scope.consent is not Consent.ACTIVE:
        issues.add(ValidationIssue.CONSENT)
    if scope.protected_exam:
        issues.add(ValidationIssue.PROTECTED_EXAM)
    if not revision.fixture_only:
        issues.add(ValidationIssue.FIXTURE_BOUNDARY)
    academic = AcademicCheck.REVIEW_REQUIRED
    if isinstance(revision.payload, RecallPayload) and not (
        issues
        & {ValidationIssue.STRUCTURE, ValidationIssue.BOUNDS, ValidationIssue.TEMPLATE}
    ):
        revision.payload.recall
        academic = AcademicCheck.VERIFIED
    return Validation(frozenset(issues), academic)


def as_candidate(
    revision: ContentRevision, approval: Approval
) -> PresentationCandidate:
    return PresentationCandidate(
        revision.revision_id,
        ContentCandidate(
            revision.objective,
            revision.kind,
            revision.template_version,
            configuration_for(revision),
            approval,
            frozenset(source.evidence_id for source in revision.sources),
            fixture_only=revision.fixture_only,
        ),
        {
            Strategy.DIRECT: "short",
            Strategy.STEPS: "steps",
            Strategy.VISUAL: "steps",
            Strategy.WORKED_EXAMPLE: "example",
            Strategy.REAL_WORLD: "example",
            Strategy.ANALOGY: "example",
        }.get(revision.presentation.strategy),
        guided=revision.presentation.guidance is Level.HIGH,
    )


def delivery_eligible(
    record: StoredRevision, scope: ContentScope, policy: ApprovalPolicy
) -> bool:
    return (
        not record.retired
        and record.approval is Approval.APPROVED
        and record.review.policy_version == policy.version
        and record.validation.valid
        and validate_revision(record.revision, scope, policy).valid
        and scope.eligibility.accepts(
            as_candidate(record.revision, record.approval), scope.context
        )
    )


class InMemoryContentRepository:
    """Append-only revision data. Reviews and retirement are separate state transitions."""

    def __init__(self):
        self._records: dict[str, StoredRevision] = {}

    def revisions(self, objective: ObjectiveRef) -> tuple[StoredRevision, ...]:
        return tuple(
            record
            for record in self._records.values()
            if record.revision.objective == objective
        )

    def add(
        self, revision: ContentRevision, scope: ContentScope, policy: ApprovalPolicy
    ) -> StoredRevision:
        if revision.revision_id in self._records:
            raise ValueError("A revision identifier cannot be overwritten")
        if any(
            prior.revision.content_id == revision.content_id
            and (
                prior.revision.objective.course_id,
                prior.revision.objective.objective_id,
                prior.revision.kind,
            )
            != (
                revision.objective.course_id,
                revision.objective.objective_id,
                revision.kind,
            )
            for prior in self._records.values()
        ):
            raise ValueError(
                "Content identity must preserve the canonical objective and block kind"
            )
        record = StoredRevision(revision, validate_revision(revision, scope, policy))
        if not record.validation.valid:
            raise ValueError("Invalid revision cannot enter review")
        self._records[revision.revision_id] = record
        return record

    def review(
        self,
        revision_id: str,
        review: AcademicReview,
        scope: ContentScope,
        policy: ApprovalPolicy,
    ) -> StoredRevision:
        record = self._records[revision_id]
        if (
            record.review is not None
            or record.retired
            or not isinstance(review.decision, Approval)
            or review.decision is Approval.PENDING
            or not valid_identifier(review.reviewer_ref)
            or review.policy_version != policy.version
            or (
                review.adaptation is not None
                and (
                    review.decision is not Approval.APPROVED
                    or not isinstance(record.revision.payload, RecallPayload)
                )
            )
            or (
                review.decision is Approval.APPROVED
                and not validate_revision(record.revision, scope, policy).valid
            )
        ):
            raise ValueError("Review is not permitted")
        reviewed = replace(record, review=review)
        self._records[revision_id] = reviewed
        return reviewed

    def retire(self, revision_id: str) -> None:
        self._records[revision_id] = replace(self._records[revision_id], retired=True)


def adapt_recall(
    record: StoredRevision,
    changes: Mapping[str, int],
    scope: ContentScope,
    policy: ApprovalPolicy,
) -> RecallPayload | None:
    if not delivery_eligible(record, scope, policy) or not isinstance(
        record.revision.payload, RecallPayload
    ):
        return None
    permission = record.review.adaptation
    if permission is None or not changes or not changes.keys() <= permission.fields:
        return None
    previous = record.revision.payload.configuration()
    if any(
        type(value) is not int or abs(value - previous[key]) > permission.maximum_delta
        for key, value in changes.items()
    ):
        return None
    result = RecallPayload(**(previous | changes))
    definition = block_definition(
        record.revision.kind, record.revision.template_version
    )
    return result if definition and definition.accepts(result.configuration()) else None
