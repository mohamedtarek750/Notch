"""Isolated request, validation, reuse and regeneration contracts. No production adapter."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from fractions import Fraction
from hashlib import sha256
from typing import Protocol

from apps.learning.learning_blocks import BlockKind, block_definition
from apps.learning.learning_content import (
    STRATEGY_BLOCK,
    ApprovalPolicy,
    Consent,
    ContentRepository,
    ContentRevision,
    ContentScope,
    Level,
    Payload,
    PresentationSpec,
    Provenance,
    RecallPayload,
    SourceRevision,
    StoredRevision,
    Strategy,
    TextPayload,
    ValidationIssue,
    VisualPayload,
    adapt_recall,
    as_candidate,
    delivery_eligible,
    valid_identifier,
    validate_revision,
)
from apps.learning.personalization import ObjectiveRef
from apps.learning.presentation_ranking import ProfileSignals, rank_fixture_candidates

GENERATION_VERSION = "development-grounded-generation-v1"


@dataclass(frozen=True)
class ContentRequest:
    kind: BlockKind
    presentation: PresentationSpec
    template_version: int = 1


@dataclass(frozen=True)
class GenerationRequest:
    objective: ObjectiveRef
    content: ContentRequest
    sources: tuple[SourceRevision, ...]
    approval_policy_version: str
    after_revision: str | None
    content_id: str | None = None
    contract_version: str = GENERATION_VERSION

    @property
    def key(self) -> str:
        return sha256(repr(self).encode()).hexdigest()


class GenerationDenied(ValueError):
    pass


class InvalidOutput(ValueError):
    def __init__(self, issue: ValidationIssue):
        super().__init__(issue.value)
        self.issue = issue


class GenerationFailure(Exception):
    """Expected provider failure. Provider internals stay outside the result contract."""


class FixtureGenerator(Protocol):
    generator_id: str

    def generate(self, request: GenerationRequest) -> object: ...


def generation_authorized(request: GenerationRequest, scope: ContentScope) -> bool:
    definition = block_definition(
        request.content.kind, request.content.template_version
    )
    supported = scope.eligibility.supported_templates.get(
        (request.content.kind, request.content.template_version)
    )
    return (
        request.contract_version == GENERATION_VERSION
        and isinstance(request.content.kind, BlockKind)
        and request.content.presentation.strategy is not Strategy.GUIDED_EXERCISE
        and request.objective == scope.context.objective
        and STRATEGY_BLOCK.get(request.content.presentation.strategy)
        == request.content.kind
        and request.content.kind in scope.eligibility.allowed_kinds
        and (
            not scope.eligibility.require_guidance
            or request.content.presentation.guidance is Level.HIGH
        )
        and (
            request.content.kind != BlockKind.SIMULATION
            or (request.objective.course_id, request.objective.objective_id)
            == ("CET351", "recall.calculate")
        )
        and definition is not None
        and supported is not None
        and (
            definition.required_accessibility | scope.eligibility.required_accessibility
        )
        <= supported
        and scope.consent is Consent.ACTIVE
        and not scope.protected_exam
        and scope.allows_sources(request.sources, processing=True)
    )


def build_generation_request(
    content: ContentRequest,
    scope: ContentScope,
    sources: tuple[SourceRevision, ...],
    policy: ApprovalPolicy,
    *,
    after_revision: str | None = None,
    content_id: str | None = None,
) -> GenerationRequest:
    if (after_revision is None) != (content_id is None) or (
        after_revision is not None
        and (not valid_identifier(after_revision) or not valid_identifier(content_id))
    ):
        raise GenerationDenied("Regeneration requires an established content revision")
    request = GenerationRequest(
        scope.context.objective,
        content,
        tuple(sorted(set(sources))),
        policy.version,
        after_revision,
        content_id,
    )
    if not generation_authorized(request, scope):
        raise GenerationDenied(
            "Fixture generation is unavailable under current authorization"
        )
    return request


def _response_payload(kind: BlockKind, data: object) -> Payload:
    if not isinstance(data, dict):
        raise InvalidOutput(ValidationIssue.STRUCTURE)
    if kind == BlockKind.SIMULATION:
        if data.keys() != {"tp", "fp", "fn", "tn", "recall"}:
            raise InvalidOutput(ValidationIssue.STRUCTURE)
        counts = {key: data[key] for key in ("tp", "fp", "fn", "tn")}
        if any(type(value) is not int for value in counts.values()):
            raise InvalidOutput(ValidationIssue.STRUCTURE)
        payload = RecallPayload(**counts)
        try:
            expected = payload.recall
        except ValueError as error:
            raise InvalidOutput(ValidationIssue.BOUNDS) from error
        claimed = data["recall"]
        if claimed is None:
            claim = None
        elif (
            isinstance(claimed, list)
            and len(claimed) == 2
            and all(type(value) is int and 0 <= value <= 2000 for value in claimed)
            and claimed[1] > 0
        ):
            claim = Fraction(*claimed)
        else:
            raise InvalidOutput(ValidationIssue.STRUCTURE)
        if claim != expected:
            raise InvalidOutput(ValidationIssue.ACADEMIC)
        return payload
    if kind == BlockKind.VISUAL_EXPLANATION:
        if (
            data.keys() != {"labels", "edges", "alternative"}
            or not isinstance(data["labels"], list)
            or not isinstance(data["edges"], list)
            or not all(isinstance(edge, list) for edge in data["edges"])
        ):
            raise InvalidOutput(ValidationIssue.STRUCTURE)
        return VisualPayload(data["labels"], data["edges"], data["alternative"])
    if data.keys() != {"sections"} or not isinstance(data["sections"], list):
        raise InvalidOutput(ValidationIssue.STRUCTURE)
    return TextPayload(data["sections"])


def parse_generation_result(
    request: GenerationRequest,
    raw: object,
    generator_id: str,
    scope: ContentScope,
    policy: ApprovalPolicy,
) -> ContentRevision:
    if not generation_authorized(request, scope):
        raise GenerationDenied("Fixture result authorization changed")
    if (
        not isinstance(raw, dict)
        or not {"payload", "citations"} <= raw.keys()
        or raw.keys() - {"payload", "citations", "confidence"}
        or not isinstance(raw["citations"], list)
        or not all(
            isinstance(pair, list)
            and len(pair) == 2
            and all(isinstance(value, str) for value in pair)
            for pair in raw["citations"]
        )
    ):
        raise InvalidOutput(ValidationIssue.STRUCTURE)
    sources = tuple(sorted({SourceRevision(*pair) for pair in raw["citations"]}))
    if not sources or not set(sources) <= set(request.sources):
        raise InvalidOutput(ValidationIssue.SOURCE)
    try:
        provenance = Provenance(
            generator_id, request.contract_version, request.key, raw.get("confidence")
        )
    except ValueError as error:
        raise InvalidOutput(ValidationIssue.STRUCTURE) from error
    identity = (
        request.objective.course_id,
        request.objective.objective_id,
        request.content.kind,
    )
    content_id = (
        request.content_id
        or "fixture-content:" + sha256(repr(identity).encode()).hexdigest()
    )
    revision = ContentRevision(
        content_id,
        f"fixture-revision:{request.key}",
        request.objective,
        request.content.kind,
        request.content.kind.value,
        request.content.template_version,
        request.content.presentation,
        _response_payload(request.content.kind, raw["payload"]),
        sources,
        request.approval_policy_version,
        provenance,
    )
    validation = validate_revision(revision, scope, policy)
    if not validation.valid:
        raise InvalidOutput(min(validation.issues, key=lambda issue: issue.value))
    return revision


class DeterministicRecallGenerator:
    """Fixture adapter with fixed, synthetic CET351 examples and no provider connection."""

    generator_id = "fixture-recall-v1"

    def generate(self, request: GenerationRequest) -> object:
        strategy = request.content.presentation.strategy
        if (request.objective.course_id, request.objective.objective_id) != (
            "CET351",
            "recall.calculate",
        ):
            raise GenerationFailure()
        if strategy is Strategy.RECALL:
            payload = {"tp": 6, "fp": 20, "fn": 4, "tn": 970, "recall": [3, 5]}
        elif strategy is Strategy.VISUAL:
            payload = {
                "labels": ["Actual positives", "Detected positives"],
                "edges": [[0, 1]],
                "alternative": "Six of ten actual positives were detected.",
            }
        else:
            payload = {
                "sections": {
                    Strategy.DIRECT: [
                        "Recall is the fraction of actual positives correctly detected."
                    ],
                    Strategy.STEPS: [
                        "Count true positives and false negatives.",
                        "Divide true positives by their sum.",
                    ],
                    Strategy.ANALOGY: [
                        "Recall is like counting how many items on a checklist you found, out of all items on that checklist."
                    ],
                    Strategy.REAL_WORLD: [
                        "When six of ten fraudulent transactions are detected, recall is three fifths."
                    ],
                    Strategy.WORKED_EXAMPLE: [
                        "There are six true positives and four false negatives.",
                        "Six divided by ten gives three fifths.",
                    ],
                }[strategy]
            }
        return {
            "payload": payload,
            "citations": [list(source) for source in request.sources],
        }


class ResolutionStatus(StrEnum):
    EXACT = "exact"
    ADAPTED = "adapted"
    FALLBACK = "fallback"
    PENDING = "pending"
    UNAVAILABLE = "unavailable"
    FAILED = "failed"


@dataclass(frozen=True)
class Resolution:
    status: ResolutionStatus
    selected: StoredRevision | None = None
    adapted: RecallPayload | None = None
    pending_revision: str | None = None
    failure: ValidationIssue | None = None


class FixtureContentService:
    def __init__(
        self, repository: ContentRepository, policy: ApprovalPolicy = ApprovalPolicy()
    ):
        self._repository = repository
        self._policy = policy
        self._attempted: set[str] = set()

    def _library(
        self, request: ContentRequest, scope: ContentScope
    ) -> tuple[StoredRevision, ...]:
        records = {
            record.revision.revision_id: record
            for record in self._repository.revisions(scope.context.objective)
            if (
                record.revision.kind == request.kind
                and record.revision.template_version == request.template_version
                and (
                    record.revision.presentation.complexity,
                    record.revision.presentation.detail,
                    record.revision.presentation.guidance,
                )
                == (
                    request.presentation.complexity,
                    request.presentation.detail,
                    request.presentation.guidance,
                )
                and delivery_eligible(record, scope, self._policy)
            )
        }
        ranking = rank_fixture_candidates(
            scope.context,
            tuple(
                as_candidate(record.revision, record.approval)
                for record in records.values()
            ),
            scope.eligibility,
            ProfileSignals(),
        )
        return tuple(
            records[block.reference.content_revision] for block in ranking.blocks
        )

    def resolve(
        self,
        request: ContentRequest,
        current_scope: Callable[[], ContentScope],
        *,
        sources: tuple[SourceRevision, ...] = (),
        generator: FixtureGenerator | None = None,
        changes: Mapping[str, int] | None = None,
        after_revision: str | None = None,
    ) -> Resolution:
        scope = current_scope()
        records = self._library(request, scope)
        exact = tuple(
            record
            for record in records
            if record.revision.presentation == request.presentation
            and record.revision.revision_id != after_revision
        )
        for record in exact:
            payload = record.revision.payload
            if (
                not changes
                or isinstance(payload, RecallPayload)
                and all(
                    type(value) is int and payload.configuration().get(key) == value
                    for key, value in changes.items()
                )
            ):
                return Resolution(ResolutionStatus.EXACT, record)
        if changes:
            for record in exact:
                if (
                    adapted := adapt_recall(record, changes, scope, self._policy)
                ) is not None:
                    return Resolution(ResolutionStatus.ADAPTED, record, adapted)
        if generator is None or changes:
            return self._fallback(request, scope)
        predecessor = next(
            (
                record
                for record in records
                if record.revision.revision_id == after_revision
            ),
            None,
        )
        if after_revision is not None and predecessor is None:
            return self._fallback(request, scope)
        if records and (after_revision is None or len(records) > 1):
            alternative = next(
                (
                    record
                    for record in records
                    if record.revision.revision_id != after_revision
                ),
                records[0],
            )
            return Resolution(ResolutionStatus.FALLBACK, alternative)
        try:
            generation = build_generation_request(
                request,
                scope,
                sources,
                self._policy,
                after_revision=after_revision,
                content_id=predecessor.revision.content_id if predecessor else None,
            )
        except GenerationDenied:
            return self._fallback(request, scope)
        previous = next(
            (
                record
                for record in self._repository.revisions(scope.context.objective)
                if record.revision.provenance
                and record.revision.provenance.request_key == generation.key
            ),
            None,
        )
        if previous is not None:
            if (
                previous.retired
                or previous.review is not None
                or not validate_revision(previous.revision, scope, self._policy).valid
            ):
                return self._fallback(request, scope)
            return self._fallback(
                request,
                scope,
                ResolutionStatus.PENDING,
                pending=previous.revision.revision_id,
            )
        if generation.key in self._attempted:
            return self._fallback(request, scope)
        scope = current_scope()
        if not generation_authorized(generation, scope):
            return (
                self._fallback(request, scope)
                if scope.context.objective == generation.objective
                else Resolution(ResolutionStatus.UNAVAILABLE)
            )
        self._attempted.add(generation.key)
        try:
            raw = generator.generate(generation)
            scope = current_scope()
            revision = parse_generation_result(
                generation, raw, generator.generator_id, scope, self._policy
            )
            self._repository.add(revision, scope, self._policy)
        except InvalidOutput as error:
            return self._fallback(
                request, scope, ResolutionStatus.FAILED, failure=error.issue
            )
        except GenerationDenied, GenerationFailure:
            scope = current_scope()
            return (
                self._fallback(request, scope, ResolutionStatus.FAILED)
                if scope.context.objective == generation.objective
                else Resolution(ResolutionStatus.FAILED)
            )
        return self._fallback(
            request, scope, ResolutionStatus.PENDING, pending=revision.revision_id
        )

    def _fallback(
        self,
        request: ContentRequest,
        scope: ContentScope,
        status: ResolutionStatus = ResolutionStatus.UNAVAILABLE,
        *,
        pending: str | None = None,
        failure: ValidationIssue | None = None,
    ) -> Resolution:
        records = self._library(request, scope)
        if records and status is ResolutionStatus.UNAVAILABLE:
            status = ResolutionStatus.FALLBACK
        return Resolution(
            status,
            records[0] if records else None,
            pending_revision=pending,
            failure=failure,
        )
