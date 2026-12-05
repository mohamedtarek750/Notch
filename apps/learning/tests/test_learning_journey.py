import json
from dataclasses import replace
from pathlib import Path
from uuid import UUID

import pytest

from apps.learning.learning_blocks import BLOCK_REGISTRY, BlockKind
from apps.learning.learning_journey import (
    JourneyStage,
    begin_fixture_remediation,
    complete_fixture_entry,
    compose_fixture_journey,
    return_from_fixture_remediation,
)
from apps.learning.learning_sequence import PlanStatus, plan_fixture_experience
from apps.learning.personalization import (
    Approval,
    ContentCandidate,
    KnowledgeContext,
    ObjectiveRef,
    PersonalizationContext,
    SavedPreferences,
)
from apps.learning.presentation_ranking import (
    BlockReference,
    FixtureEligibility,
    PresentationCandidate,
    ProfileSignals,
    rank_fixture_candidates,
)


def _fixture_inputs():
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


def _plan(inputs, objective_id, preference):
    context, eligibility, candidates = inputs
    objective = replace(context.objective, objective_id=objective_id)
    context = replace(
        context,
        objective=objective,
        preferences=replace(context.preferences, presentation=preference),
    )
    eligibility = replace(eligibility, objective=objective)
    candidates = tuple(
        replace(candidate, content=replace(candidate.content, objective=objective))
        for candidate in candidates
    )
    plan = plan_fixture_experience(
        objective_id,
        rank_fixture_candidates(context, candidates, eligibility, ProfileSignals()),
    )
    references = {
        block.reference: replace(
            block.reference,
            content_revision=f"{objective_id}.{block.reference.content_revision}",
        )
        for block in plan.blocks
    }
    blocks = tuple(
        replace(block, reference=references[block.reference]) for block in plan.blocks
    )
    checkpoint = references[plan.checkpoint]
    return replace(plan, blocks=blocks, checkpoint=checkpoint)


def test_journey_keeps_subconcept_checkpoints_optional_checks_and_whole_check_last():
    inputs = _fixture_inputs()
    first = _plan(inputs, "recall.parts", "steps")
    first = replace(
        first,
        blocks=(replace(first.blocks[0], completed=True), *first.blocks[1:]),
    )
    second = _plan(inputs, "recall.ratio", "example")
    whole = BlockReference("whole-concept", BlockKind.PRACTICE_CHECKPOINT, 1)
    intermediate = BlockReference("quick-check", BlockKind.PRACTICE_CHECKPOINT, 1)
    journey = compose_fixture_journey(
        ObjectiveRef("CET351", "fixture-release", "recall.lecture"),
        (first, second),
        whole,
        intermediate_checks={
            first.blocks[0].reference.content_revision: (intermediate,)
        },
    )

    stages = [entry.stage for entry in journey.entries]
    assert journey.fixture_only
    assert journey.complete is False
    assert stages.count(JourneyStage.SUBCONCEPT_CHECKPOINT) == 2
    assert stages.count(JourneyStage.INTERMEDIATE_CHECK) == 1
    assert stages[-1] is JourneyStage.WHOLE_CONCEPT_CHECKPOINT
    assert journey.entries[-1].required
    assert first.blocks[0].reference in journey.completed
    assert journey.active.reference == journey.entries[1].reference
    with pytest.raises(ValueError):
        complete_fixture_entry(journey, whole, expected_revision=journey.revision)

    while journey.active is not None:
        journey = complete_fixture_entry(
            journey, journey.active.reference, expected_revision=journey.revision
        )
    assert journey.complete
    assert journey.entries[-1].reference == whole


def test_journey_remediation_restores_the_exact_uncompleted_block():
    plan = _plan(_fixture_inputs(), "recall.parts", "steps")
    journey = compose_fixture_journey(
        ObjectiveRef("CET351", "fixture-release", "recall.lecture"),
        (plan,),
        BlockReference("whole-concept", BlockKind.PRACTICE_CHECKPOINT, 1),
    )
    initial = journey.active.reference
    journey = complete_fixture_entry(
        journey, initial, expected_revision=journey.revision
    )
    saved = journey.active.reference
    journey = begin_fixture_remediation(journey, "actual-positives")
    assert journey.remediation_objective_id == "actual-positives"
    assert journey.active.reference == saved
    journey = return_from_fixture_remediation(journey)
    assert journey.remediation_objective_id is None
    assert journey.active.reference == saved


def test_journey_rejects_a_missing_required_subconcept_checkpoint():
    plan = _plan(_fixture_inputs(), "recall.parts", "steps")
    missing = replace(
        plan, checkpoint=None, blocks=plan.blocks[:-1], status=PlanStatus.INCOMPLETE
    )
    with pytest.raises(ValueError, match="eligible plan and required checkpoint"):
        compose_fixture_journey(
            ObjectiveRef("CET351", "fixture-release", "recall.lecture"),
            (missing,),
            BlockReference("whole-concept", BlockKind.PRACTICE_CHECKPOINT, 1),
        )
