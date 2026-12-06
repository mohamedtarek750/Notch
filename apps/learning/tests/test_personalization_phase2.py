import json
from dataclasses import replace
from fractions import Fraction
from pathlib import Path
from uuid import UUID

import pytest

from apps.learning.learning_blocks import BLOCK_REGISTRY, Accessibility, BlockKind
from apps.learning.learning_sequence import (
    EventTrigger,
    PlanStatus,
    ReplanDisposition,
    ReplanEvent,
    Stage,
    plan_fixture_experience,
    record_block_completion,
    replan_fixture_experience,
)
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    LearningSession,
    MasterySnapshot,
)
from apps.learning.personalization import (
    Approval,
    ContentCandidate,
    KnowledgeContext,
    ObjectiveRef,
    PersonalizationContext,
    SavedPreferences,
)
from apps.learning.presentation_ranking import (
    DEVELOPMENT_RANKING,
    Criterion,
    FixtureEligibility,
    PresentationCandidate,
    ProfileSignals,
    RankingReason,
    Signal,
    SignalScope,
    rank_fixture_candidates,
    resolve_profile,
)


@pytest.fixture
def fixture_inputs():
    data = json.loads(
        (
            Path(__file__).resolve().parents[3]
            / "tests/fixtures/personalization-recall-v1.json"
        ).read_text(encoding="utf-8")
    )
    objective = ObjectiveRef(data["course_id"], "fixture-release", data["objective_id"])
    evidence = frozenset({"fixture-recall-source"})
    context = PersonalizationContext(
        UUID(int=1),
        UUID(int=2),
        objective,
        KnowledgeContext("recall", None, 0, "not_assessed", "proceed", "fixture"),
        SavedPreferences(),
        None,
        evidence,
    )
    eligibility = FixtureEligibility(
        objective,
        evidence,
        {
            key: definition.required_accessibility
            for key, definition in BLOCK_REGISTRY.items()
        },
    )
    definitions = (
        ("explain", BlockKind.EXPLANATION, "detailed", {"explanation_ref": "recall:1"}),
        ("visual", BlockKind.VISUAL_EXPLANATION, "steps", {"visual_ref": "recall:2"}),
        ("example", BlockKind.WORKED_EXAMPLE, "example", {"example_ref": "recall:3"}),
        ("simulate", BlockKind.SIMULATION, "example", data["configuration"]),
        ("guide", BlockKind.GUIDED_EXERCISE, "steps", {"exercise_ref": "recall:4"}),
        ("checkpoint", BlockKind.PRACTICE_CHECKPOINT, None, {}),
    )
    candidates = tuple(
        PresentationCandidate(
            name,
            ContentCandidate(
                objective, kind, 1, configuration, Approval.APPROVED, evidence
            ),
            style,
        )
        for name, kind, style, configuration in definitions
    )
    return context, eligibility, candidates


def refs(plan):
    return [block.reference.content_revision for block in plan.blocks]


def ranking(inputs, signals=ProfileSignals()):
    context, eligibility, candidates = inputs
    return rank_fixture_candidates(context, candidates, eligibility, signals)


@pytest.mark.parametrize(
    ("preference", "expected"),
    [
        (None, ["explain", "guide", "checkpoint"]),
        ("steps", ["visual", "guide", "checkpoint"]),
        ("example", ["example", "simulate", "checkpoint"]),
    ],
)
def test_three_profiles_have_deterministic_rankings_and_pedagogical_plans(
    fixture_inputs, preference, expected
):
    context, eligibility, candidates = fixture_inputs
    context = replace(context, preferences=SavedPreferences(presentation=preference))
    original = ranking((context, eligibility, candidates))
    assert original == ranking((context, eligibility, tuple(reversed(candidates))))
    expected_order = {
        None: ["explain", "guide", "visual", "example", "simulate", "checkpoint"],
        "steps": ["guide", "visual", "explain", "example", "simulate", "checkpoint"],
        "example": ["example", "simulate", "explain", "guide", "visual", "checkpoint"],
    }
    assert [
        block.reference.content_revision for block in original.blocks
    ] == expected_order[preference]
    plan = plan_fixture_experience("fixture", original)
    assert refs(plan) == expected
    assert plan.fixture_only
    assert plan.status is PlanStatus.READY
    assert plan.checkpoint == plan.blocks[-1].reference
    assert plan.active == plan.blocks[0].reference
    if preference is None:
        assert all(
            block.score is None and block.reason is RankingReason.PEDAGOGICAL_DEFAULT
            for block in original.blocks
        )


def test_hierarchy_reliability_and_separation(fixture_inputs):
    context, _, _ = fixture_inputs
    context = replace(
        context,
        preferences=SavedPreferences(presentation="short"),
        temporary_presentation="example",
    )
    observed = {"short": Signal(0.7), "steps": Signal(0.4)}
    signals = ProfileSignals(
        observed_global=observed,
        observed_courses={"CET351": {"steps": Signal(0.8)}},
        observed_concepts={
            ("CET351", "recall"): {"steps": Signal(1, 0.49), "example": Signal(0.9)}
        },
        effectiveness_global={"steps": Signal(0.6)},
        effectiveness_concepts={("another-course", "recall"): {"steps": Signal(1)}},
    )
    profile = resolve_profile(context, signals)
    assert profile.explicit == "short"
    assert profile.temporary == "example"
    assert profile.observed["steps"].scope is SignalScope.COURSE
    assert profile.observed["short"].scope is SignalScope.GLOBAL
    assert profile.observed["example"].scope is SignalScope.CONCEPT
    assert profile.effectiveness["steps"].signal == Signal(0.6)
    assert "example" not in profile.effectiveness
    assert resolve_profile(replace(context, session_id=None), signals).temporary is None
    assert observed == {"short": Signal(0.7), "steps": Signal(0.4)}


def test_onboarding_formats_feed_explicit_ranking_without_collapsing_detail(fixture_inputs):
    context, _, _ = fixture_inputs
    context = replace(context, preferences=SavedPreferences(
        presentation="short",
        onboarding={"presentations": ["step_by_step", "worked_examples"], "explanation_detail": "detailed"},
    ))
    profile = resolve_profile(context, ProfileSignals())
    assert profile.explicit is None
    assert profile.preferred_presentations == frozenset({"steps", "example"})
    automatic = replace(context, preferences=SavedPreferences(
        presentation="short", onboarding={"presentations": ["automatic"]},
    ))
    auto_profile = resolve_profile(automatic, ProfileSignals())
    assert auto_profile.explicit is None and auto_profile.preferred_presentations == frozenset()


def test_weight_normalization_and_supported_knowledge_mapping(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    candidate = replace(
        candidates[0],
        academic=Signal(0.8, 0.5),
        knowledge_by_band={"developing": Signal(0.4)},
    )
    context = replace(
        context,
        knowledge=replace(
            context.knowledge, mastery_estimate=0.3, evidence_band="developing"
        ),
    )
    signals = ProfileSignals(
        effectiveness_global={"detailed": Signal(1, 0.49)},
        observed_global={"detailed": Signal(0, 1)},
    )
    block = ranking((context, eligibility, (candidate,)), signals).blocks[0]
    assert block.score == Fraction(11, 25)
    assert {term.criterion: term.normalized_weight for term in block.contributions} == {
        Criterion.ACADEMIC: Fraction(3, 10),
        Criterion.KNOWLEDGE: Fraction(1, 2),
        Criterion.OBSERVED: Fraction(1, 5),
    }
    unsupported = replace(
        context, knowledge=replace(context.knowledge, evidence_band="other")
    )
    block = ranking((unsupported, eligibility, (candidate,))).blocks[0]
    assert block.score == Fraction(4, 5)
    assert [term.criterion for term in block.contributions] == [Criterion.ACADEMIC]


@pytest.mark.parametrize("invalid", [-1, 1.1, float("nan"), float("inf"), True, "0.5"])
def test_invalid_signal_and_policy_values(invalid):
    with pytest.raises(ValueError):
        Signal(invalid)
    with pytest.raises(ValueError):
        Signal(0.5, invalid)
    with pytest.raises(ValueError):
        replace(
            DEVELOPMENT_RANKING,
            weights={**DEVELOPMENT_RANKING.weights, Criterion.ACADEMIC: invalid},
        )


def test_zero_denominator_and_tie_break(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    first = replace(candidates[0], academic=Signal(1, 0))
    second = replace(first, content_revision="a-first")
    policy = replace(DEVELOPMENT_RANKING, minimum_reliability=0)
    result = rank_fixture_candidates(
        context, (first, second), eligibility, ProfileSignals(), policy
    )
    assert [block.reference.content_revision for block in result.blocks] == [
        "a-first",
        "explain",
    ]
    assert all(
        block.score is None and not block.contributions for block in result.blocks
    )
    with pytest.raises(ValueError):
        replace(policy, weights=dict.fromkeys(Criterion, 0))


def test_eligibility_precedes_scoring_and_temporary_override(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    context = replace(context, temporary_presentation="example")
    first, visual, example, simulation, guided, checkpoint = candidates
    forged = replace(
        first, content=replace(first.content, fixture_only=False), academic=Signal(1)
    )
    unsupported = replace(
        visual, content=replace(visual.content, version=999), academic=Signal(1)
    )
    invalid = replace(
        simulation,
        content=replace(simulation.content, configuration={"tp": 5}),
        academic=Signal(1),
    )
    pending = replace(
        example,
        content=replace(example.content, approval=Approval.PENDING),
        academic=Signal(1),
    )
    supported = dict(eligibility.supported_templates)
    supported.pop((BlockKind.GUIDED_EXERCISE, 1))
    supported[(BlockKind.VISUAL_EXPLANATION, 1)] = frozenset({Accessibility.KEYBOARD})
    result = ranking(
        (
            context,
            replace(eligibility, supported_templates=supported),
            (
                forged,
                unsupported,
                invalid,
                pending,
                guided,
                visual,
                checkpoint,
            ),
        )
    )
    assert [block.reference for block in result.blocks] == [checkpoint.reference]
    assert not any(
        definition.renderer_available for definition in BLOCK_REGISTRY.values()
    )
    result = ranking((context, eligibility, candidates))
    assert result.blocks[0].reason is RankingReason.TEMPORARY_REQUEST
    assert refs(plan_fixture_experience("fixture", result)) == [
        "example",
        "simulate",
        "checkpoint",
    ]
    required = ranking(
        (
            context,
            replace(eligibility, require_guidance=True),
            (replace(first, guided=True), *candidates[1:]),
        )
    )
    assert refs(plan_fixture_experience("fixture", required)) == [
        "explain",
        "checkpoint",
    ]


def test_missing_required_content_cannot_complete_plan(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    plan = plan_fixture_experience(
        "fixture", ranking((context, eligibility, candidates[:-1]))
    )
    assert plan.status is PlanStatus.INCOMPLETE
    assert plan.checkpoint is None
    assert plan.missing_required_stages == {Stage.CHECKPOINT}
    while plan.active:
        plan = record_block_completion(
            plan, plan.active, expected_revision=plan.revision
        )
    assert plan.status is PlanStatus.INCOMPLETE
    plan = plan_fixture_experience(
        "fixture", ranking((context, eligibility, candidates[-1:]))
    )
    assert plan.status is PlanStatus.UNAVAILABLE
    assert plan.active is None
    with pytest.raises(ValueError):
        record_block_completion(plan, None, expected_revision=plan.revision)


def test_reliable_academic_unsuitability_blocks_temporary_request(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    context = replace(context, temporary_presentation="example")
    candidates = tuple(
        replace(candidate, academic=Signal(0.49))
        if candidate.presentation == "example"
        else candidate
        for candidate in candidates
    )
    result = ranking((context, eligibility, candidates))
    assert all(block.presentation != "example" for block in result.blocks)
    assert refs(plan_fixture_experience("fixture", result)) == [
        "explain",
        "guide",
        "checkpoint",
    ]


@pytest.mark.parametrize(
    "trigger",
    [
        EventTrigger.ACADEMIC_CONTEXT_CHANGED,
        EventTrigger.REMEDIATION_RETURN,
        EventTrigger.DIFFICULTY_EVIDENCE,
    ],
)
def test_replanning_only_replaces_future_blocks(fixture_inputs, trigger):
    context, eligibility, candidates = fixture_inputs
    # Start with two stages so the active introduction can be preserved while a future activity changes.
    initial = plan_fixture_experience("fixture", ranking(fixture_inputs))
    changed = ranking(
        (replace(context, temporary_presentation="example"), eligibility, candidates)
    )
    event = ReplanEvent("evt", "fixture", initial.revision, trigger)
    result = replan_fixture_experience(initial, event, changed)
    assert result.disposition is ReplanDisposition.APPLIED
    assert refs(result.plan) == ["explain", "simulate", "checkpoint"]
    assert result.plan.active == initial.active
    active_application = record_block_completion(
        result.plan, result.plan.active, expected_revision=result.plan.revision
    )
    later = ReplanEvent("later", "fixture", active_application.revision, trigger)
    next_result = replan_fixture_experience(
        active_application, later, ranking(fixture_inputs)
    )
    assert refs(next_result.plan) == ["explain", "simulate", "checkpoint"]
    assert next_result.plan.blocks[0].completed
    assert next_result.plan.active == active_application.active
    assert (
        replan_fixture_experience(result.plan, event, changed).disposition
        is ReplanDisposition.DUPLICATE
    )
    stale = replace(event, event_id="stale")
    assert (
        replan_fixture_experience(result.plan, stale, changed).disposition
        is ReplanDisposition.STALE
    )


def test_explicit_request_can_replace_active_but_not_checkpoint(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    initial = plan_fixture_experience("fixture", ranking(fixture_inputs))
    changed = ranking(
        (replace(context, temporary_presentation="example"), eligibility, candidates)
    )
    event = ReplanEvent(
        "request",
        "fixture",
        initial.revision,
        EventTrigger.PRESENTATION_REQUEST,
        replace_active=True,
    )
    plan = replan_fixture_experience(initial, event, changed).plan
    assert refs(plan) == ["example", "simulate", "checkpoint"]
    for _ in range(2):
        plan = record_block_completion(
            plan, plan.active, expected_revision=plan.revision
        )
    event = replace(event, event_id="request-2", expected_revision=plan.revision)
    assert (
        replan_fixture_experience(plan, event, changed).plan.active == plan.checkpoint
    )


def test_revocation_suppresses_completed_and_active_even_on_stale_event(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    plan = plan_fixture_experience("fixture", ranking(fixture_inputs))
    plan = record_block_completion(plan, plan.active, expected_revision=plan.revision)
    revoked = ranking(
        (context, replace(eligibility, evidence_ids=frozenset()), candidates)
    )
    event = ReplanEvent("revoke", "fixture", 1, EventTrigger.AUTHORIZATION_CHANGED)
    result = replan_fixture_experience(plan, event, revoked)
    assert result.disposition is ReplanDisposition.STALE
    assert result.plan.status is PlanStatus.UNAVAILABLE
    assert result.plan.active is None and not result.plan.blocks
    assert result.plan.invalidated == {block.reference for block in plan.blocks}


def test_release_change_revalidates_entire_plan(fixture_inputs):
    context, eligibility, candidates = fixture_inputs
    plan = plan_fixture_experience("fixture", ranking(fixture_inputs))
    plan = record_block_completion(plan, plan.active, expected_revision=plan.revision)
    objective = replace(context.objective, release_id="new-release")
    event = ReplanEvent(
        "publication", "fixture", plan.revision, EventTrigger.AUTHORIZATION_CHANGED
    )
    unavailable = ranking(
        (replace(context, objective=objective), eligibility, candidates)
    )
    revised = replan_fixture_experience(plan, event, unavailable).plan
    assert revised.objective == objective
    assert revised.invalidated and not revised.blocks
    assert revised.status is PlanStatus.UNAVAILABLE


@pytest.mark.django_db
def test_planning_does_not_write_delivery_or_academic_state(fixture_inputs):
    models = (Delivery, InteractionEvent, MasterySnapshot, LearningSession)
    before = [model.objects.count() for model in models]
    current = ranking(fixture_inputs)
    plan = plan_fixture_experience("fixture", current)
    plan = record_block_completion(plan, plan.active, expected_revision=plan.revision)
    replan_fixture_experience(
        plan,
        ReplanEvent(
            "evidence",
            "fixture",
            plan.revision,
            EventTrigger.DIFFICULTY_EVIDENCE,
        ),
        current,
    )
    assert before == [model.objects.count() for model in models]
