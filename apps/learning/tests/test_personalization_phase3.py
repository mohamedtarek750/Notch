import json
from dataclasses import FrozenInstanceError, replace
from fractions import Fraction
from pathlib import Path
from uuid import UUID

import pytest

from apps.core.middleware import tenant_context
from apps.knowledge.models import ConceptEvaluation
from apps.learning.content_generation import (
    ContentRequest,
    DeterministicRecallGenerator,
    FixtureContentService,
    GenerationDenied,
    GenerationFailure,
    InvalidOutput,
    ResolutionStatus,
    build_generation_request,
    parse_generation_result,
)
from apps.learning.learning_blocks import BLOCK_REGISTRY, BlockKind
from apps.learning.learning_content import (
    STRATEGY_BLOCK,
    AcademicCheck,
    AcademicReview,
    ApprovalPolicy,
    Consent,
    ContentRevision,
    ContentScope,
    InMemoryContentRepository,
    PresentationSpec,
    RecallAdaptation,
    RecallPayload,
    SourceRevision,
    Strategy,
    TextPayload,
    ValidationIssue,
    delivery_eligible,
    validate_revision,
)
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    LearningSession,
    MasterySnapshot,
)
from apps.learning.personalization import (
    Approval,
    KnowledgeContext,
    ObjectiveRef,
    PersonalizationContext,
    SavedPreferences,
)
from apps.learning.presentation_ranking import FixtureEligibility

POLICY = ApprovalPolicy()
SOURCE = SourceRevision("fixture-material-v1", "fixture-recall-page")


def request(strategy=Strategy.RECALL):
    return ContentRequest(STRATEGY_BLOCK[strategy], PresentationSpec(strategy))


@pytest.fixture
def scope():
    objective = ObjectiveRef("CET351", "fixture-release", "recall.calculate")
    evidence = frozenset({SOURCE.evidence_id})
    context = PersonalizationContext(
        UUID(int=3),
        UUID(int=4),
        objective,
        KnowledgeContext("recall", None, 0, "not_assessed", "proceed", "fixture"),
        SavedPreferences(presentation="steps"),
        "example",
        evidence,
    )
    support = {
        key: definition.required_accessibility
        for key, definition in BLOCK_REGISTRY.items()
    }
    return ContentScope(
        context,
        FixtureEligibility(objective, evidence, support),
        frozenset({SOURCE}),
        frozenset({SOURCE}),
        Consent.ACTIVE,
    )


@pytest.fixture
def repository():
    return InMemoryContentRepository()


def seeded(
    scope,
    repository,
    strategy=Strategy.RECALL,
    *,
    revision_id="fixture-revision",
    approve=True,
    adaptation=None,
):
    content = request(strategy)
    path = (
        Path(__file__).resolve().parents[3]
        / "tests/fixtures/personalization-recall-v1.json"
    )
    fixture = json.loads(path.read_text(encoding="utf-8"))
    payload = (
        RecallPayload(**fixture["configuration"])
        if strategy is Strategy.RECALL
        else TextPayload(("Recall uses actual positives.",))
    )
    revision = ContentRevision(
        "fixture-content",
        revision_id,
        scope.context.objective,
        content.kind,
        content.kind.value,
        1,
        content.presentation,
        payload,
        (SOURCE,),
        POLICY.version,
    )
    record = repository.add(revision, scope, POLICY)
    if approve:
        record = repository.review(
            revision_id,
            AcademicReview(
                Approval.APPROVED, "fixture-reviewer", POLICY.version, adaptation
            ),
            scope,
            POLICY,
        )
    return record


def test_immutable_approved_revision_requires_new_validation_and_approval(
    scope, repository
):
    record = seeded(scope, repository)
    assert record.validation.academic is AcademicCheck.VERIFIED
    assert record.revision.payload.recall == Fraction(3, 5)
    with pytest.raises(FrozenInstanceError):
        record.revision.payload.tp = 9
    with pytest.raises(ValueError):
        repository.add(
            replace(record.revision, payload=RecallPayload(9, 0, 1, 1)), scope, POLICY
        )
    edited = repository.add(
        replace(record.revision, revision_id="fixture-edit"), scope, POLICY
    )
    assert edited.approval is Approval.PENDING
    with pytest.raises(ValueError):
        repository.review(
            record.revision.revision_id,
            AcademicReview(Approval.REJECTED, "reviewer", POLICY.version),
            scope,
            POLICY,
        )
    repository.retire(record.revision.revision_id)
    retired, _ = repository.revisions(scope.context.objective)
    assert retired.approval is Approval.APPROVED
    assert not delivery_eligible(retired, scope, POLICY)


@pytest.mark.parametrize(
    ("change", "issue"),
    [
        ({"payload": TextPayload(["<script>"])}, ValidationIssue.STRUCTURE),
        ({"payload": RecallPayload(1001, 0, 2, 0)}, ValidationIssue.BOUNDS),
        ({"template_version": 2}, ValidationIssue.TEMPLATE),
        ({"template_id": "custom"}, ValidationIssue.TEMPLATE),
        ({"kind": BlockKind.PRACTICE_CHECKPOINT}, ValidationIssue.TEMPLATE),
        ({"fixture_only": False}, ValidationIssue.FIXTURE_BOUNDARY),
        ({"approval_policy_version": "obsolete"}, ValidationIssue.REVIEW_POLICY),
    ],
)
def test_invalid_revisions_cannot_enter_library(scope, repository, change, issue):
    record = seeded(scope, repository)
    revision = replace(record.revision, revision_id="invalid", **change)
    assert issue in validate_revision(revision, scope, POLICY).issues
    with pytest.raises(ValueError):
        repository.add(revision, scope, POLICY)


def test_lookup_exact_bounded_adaptation_and_revocation(scope, repository):
    record = seeded(scope, repository, adaptation=RecallAdaptation({"tp"}, 2))
    service = FixtureContentService(repository)
    assert service.resolve(request(), lambda: scope).selected == record
    adapted = service.resolve(request(), lambda: scope, changes={"tp": 8})
    assert adapted.status is ResolutionStatus.ADAPTED
    assert adapted.adapted.recall == Fraction(2, 3)
    assert adapted.selected.revision.payload.tp == 6
    for changes in ({"tp": 10}, {"fp": 21}, {"tp": True}):
        assert (
            service.resolve(request(), lambda: scope, changes=changes).status
            is ResolutionStatus.FALLBACK
        )
    revoked = replace(
        scope,
        display_sources=frozenset({SourceRevision("new-material", SOURCE.evidence_id)}),
    )
    assert (
        service.resolve(request(), lambda: revoked).status
        is ResolutionStatus.UNAVAILABLE
    )
    new_objective = replace(scope.context.objective, release_id="new-release")
    stale = replace(scope, context=replace(scope.context, objective=new_objective))
    assert not delivery_eligible(record, stale, POLICY)
    assert (
        service.resolve(request(), lambda: stale).status is ResolutionStatus.UNAVAILABLE
    )
    unsupported = replace(
        scope, eligibility=replace(scope.eligibility, supported_templates={})
    )
    assert not delivery_eligible(record, unsupported, POLICY)


@pytest.mark.parametrize(
    "strategy",
    [strategy for strategy in Strategy if strategy is not Strategy.GUIDED_EXERCISE],
)
def test_grounded_request_and_closed_response_contracts(scope, strategy):
    generation = build_generation_request(
        request(strategy), scope, (SOURCE, SOURCE), POLICY
    )
    assert generation.sources == (SOURCE,)
    assert generation.objective == scope.context.objective
    assert not hasattr(generation, "learner_id")
    assert not hasattr(generation, "preferences")
    fake = DeterministicRecallGenerator()
    revision = parse_generation_result(
        generation, fake.generate(generation), fake.generator_id, scope, POLICY
    )
    assert revision.provenance.confidence is None
    academic = validate_revision(revision, scope, POLICY).academic
    assert academic is (
        AcademicCheck.VERIFIED
        if strategy is Strategy.RECALL
        else AcademicCheck.REVIEW_REQUIRED
    )


@pytest.mark.parametrize(
    "change",
    [
        {"display_sources": frozenset()},
        {"model_sources": frozenset()},
        {"consent": Consent.MISSING},
        {"consent": Consent.WITHDRAWN},
        {"protected_exam": True},
    ],
)
def test_generation_rechecks_source_rights_consent_and_exam(scope, change):
    denied = replace(scope, **change)
    with pytest.raises(GenerationDenied):
        build_generation_request(request(), denied, (SOURCE,), POLICY)
    generation = build_generation_request(request(), scope, (SOURCE,), POLICY)
    fake = DeterministicRecallGenerator()
    with pytest.raises(GenerationDenied):
        parse_generation_result(
            generation, fake.generate(generation), fake.generator_id, denied, POLICY
        )


def test_malformed_unauthorized_and_incorrect_output(scope):
    generation = build_generation_request(request(), scope, (SOURCE,), POLICY)
    raw = DeterministicRecallGenerator().generate(generation)
    for changes, issue in (
        ({"approval": "approved"}, ValidationIssue.STRUCTURE),
        (
            {"citations": [["fixture-material-v2", SOURCE.evidence_id]]},
            ValidationIssue.SOURCE,
        ),
        ({"payload": {**raw["payload"], "tp": 1001}}, ValidationIssue.BOUNDS),
        ({"payload": {**raw["payload"], "recall": [1, 1]}}, ValidationIssue.ACADEMIC),
    ):
        with pytest.raises(InvalidOutput) as error:
            parse_generation_result(generation, raw | changes, "fixture", scope, POLICY)
        assert error.value.issue is issue
    zero = {"tp": 0, "fp": 2, "fn": 0, "tn": 1, "recall": None}
    result = parse_generation_result(
        generation, raw | {"payload": zero}, "fixture", scope, POLICY
    )
    assert result.payload.recall is None
    with pytest.raises(InvalidOutput):
        parse_generation_result(
            generation,
            raw | {"payload": zero | {"recall": [0, 1]}},
            "fixture",
            scope,
            POLICY,
        )


class TrackingFake(DeterministicRecallGenerator):
    def __init__(self, action=lambda: None):
        self.calls = 0
        self.action = action

    def generate(self, generation):
        self.calls += 1
        self.action()
        return super().generate(generation)


@pytest.mark.parametrize("confidence", [None, 1.0])
def test_confidence_never_grants_approval(scope, repository, confidence):
    generation = build_generation_request(request(), scope, (SOURCE,), POLICY)
    fake = DeterministicRecallGenerator()
    raw = fake.generate(generation) | {"confidence": confidence}
    revision = parse_generation_result(
        generation, raw, fake.generator_id, scope, POLICY
    )
    assert revision.provenance.confidence is confidence
    pending = repository.add(revision, scope, POLICY)
    assert pending.approval is Approval.PENDING
    assert not delivery_eligible(pending, scope, POLICY)
    approved = repository.review(
        revision.revision_id,
        AcademicReview(Approval.APPROVED, "fixture-reviewer", POLICY.version),
        scope,
        POLICY,
    )
    assert delivery_eligible(approved, scope, POLICY)
    assert not delivery_eligible(
        approved, replace(scope, consent=Consent.WITHDRAWN), POLICY
    )


def test_dispatch_rechecks_current_consent_before_invoking_fake(scope, repository):
    fake = TrackingFake()
    withdrawn = replace(scope, consent=Consent.WITHDRAWN)
    snapshots = iter((scope, withdrawn))
    result = FixtureContentService(repository).resolve(
        request(),
        lambda: next(snapshots),
        sources=(SOURCE,),
        generator=fake,
    )
    assert result.status is ResolutionStatus.UNAVAILABLE
    assert fake.calls == 0


def test_reuse_then_regenerate_once_keep_fallback_and_preferences(scope, repository):
    record = seeded(scope, repository, Strategy.DIRECT)
    fake = TrackingFake()
    service = FixtureContentService(repository)
    desired = request(Strategy.STEPS)
    assert (
        service.resolve(
            desired, lambda: scope, sources=(SOURCE,), generator=fake
        ).status
        is ResolutionStatus.FALLBACK
    )
    assert fake.calls == 0
    options = {
        "sources": (SOURCE,),
        "generator": fake,
        "after_revision": record.revision.revision_id,
    }
    first = service.resolve(desired, lambda: scope, **options)
    second = service.resolve(desired, lambda: scope, **options)
    assert first == second
    assert fake.calls == 1
    assert first.status is ResolutionStatus.PENDING and first.selected == record
    pending = repository.revisions(scope.context.objective)[1]
    assert pending.revision.content_id == record.revision.content_id
    assert pending.approval is Approval.PENDING
    assert not delivery_eligible(pending, scope, POLICY)
    repository.review(
        first.pending_revision,
        AcademicReview(Approval.REJECTED, "fixture-reviewer", POLICY.version),
        scope,
        POLICY,
    )
    assert service.resolve(desired, lambda: scope, **options).selected == record
    assert fake.calls == 1
    assert scope.context.preferences.presentation == "steps"
    assert scope.context.temporary_presentation == "example"


def test_failed_generation_has_safe_fallback_and_revoked_result_is_discarded(
    scope, repository
):
    record = seeded(scope, repository, Strategy.DIRECT)
    service = FixtureContentService(repository)

    def fail():
        raise GenerationFailure()

    desired = request(Strategy.STEPS)
    result = service.resolve(
        desired,
        lambda: scope,
        sources=(SOURCE,),
        generator=TrackingFake(fail),
        after_revision=record.revision.revision_id,
    )
    assert result.status is ResolutionStatus.FAILED and result.selected == record

    scopes = iter(
        (
            scope,
            scope,
            replace(scope, model_sources=frozenset(), display_sources=frozenset()),
        )
    )
    revoked = replace(scope, model_sources=frozenset(), display_sources=frozenset())
    result = service.resolve(
        request(Strategy.ANALOGY),
        lambda: next(scopes, revoked),
        sources=(SOURCE,),
        generator=TrackingFake(),
        after_revision=record.revision.revision_id,
    )
    assert result.status is ResolutionStatus.FAILED and result.selected is None
    assert repository.revisions(scope.context.objective) == (record,)


@pytest.mark.django_db
def test_fixture_generation_creates_no_learning_or_instructor_db_writes(
    scope, repository
):
    models = (
        Delivery,
        InteractionEvent,
        MasterySnapshot,
        LearningSession,
        ConceptEvaluation,
    )
    with tenant_context():
        before = [model.objects.count() for model in models]
    result = FixtureContentService(repository).resolve(
        request(),
        lambda: scope,
        sources=(SOURCE,),
        generator=DeterministicRecallGenerator(),
    )
    assert result.status is ResolutionStatus.PENDING and result.selected is None
    with tenant_context():
        assert [model.objects.count() for model in models] == before
