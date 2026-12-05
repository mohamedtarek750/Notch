"""Fixture-only composition of personalized blocks into a concept learning journey."""

from dataclasses import dataclass, field, replace
from enum import StrEnum
from typing import Mapping

from apps.learning.learning_blocks import BlockKind
from apps.learning.learning_sequence import LearningPlan, PlanStatus
from apps.learning.personalization import ObjectiveRef
from apps.learning.presentation_ranking import BlockReference


class JourneyStage(StrEnum):
    LEARNING_BLOCK = "learning_block"
    INTERMEDIATE_CHECK = "intermediate_check"
    SUBCONCEPT_CHECKPOINT = "subconcept_checkpoint"
    WHOLE_CONCEPT_CHECKPOINT = "whole_concept_checkpoint"


@dataclass(frozen=True)
class JourneyEntry:
    objective_id: str
    reference: BlockReference
    stage: JourneyStage
    required: bool


@dataclass(frozen=True)
class LearningJourney:
    objective: ObjectiveRef
    entries: tuple[JourneyEntry, ...]
    completed: frozenset[BlockReference]
    revision: int
    remediation_objective_id: str | None = None
    return_reference: BlockReference | None = None
    fixture_only: bool = field(default=True, init=False)

    @property
    def active(self) -> JourneyEntry | None:
        return next(
            (entry for entry in self.entries if entry.reference not in self.completed),
            None,
        )

    @property
    def complete(self) -> bool:
        return self.active is None


def compose_fixture_journey(
    objective: ObjectiveRef,
    subconcept_plans: tuple[LearningPlan, ...],
    whole_concept_checkpoint: BlockReference,
    *,
    intermediate_checks: Mapping[str, tuple[BlockReference, ...]] | None = None,
) -> LearningJourney:
    """Keep each sub-concept checkpoint and add the whole-concept check last."""
    if (
        not subconcept_plans
        or whole_concept_checkpoint.kind is not BlockKind.PRACTICE_CHECKPOINT
    ):
        raise ValueError(
            "A journey needs sub-concept plans and a whole-concept checkpoint"
        )
    if whole_concept_checkpoint.template_version != 1:
        raise ValueError("Unsupported whole-concept checkpoint version")
    objective_ids = [plan.objective.objective_id for plan in subconcept_plans]
    if len(set(objective_ids)) != len(objective_ids):
        raise ValueError("Sub-concept objectives must be unique")
    if any(
        plan.objective.course_id != objective.course_id
        or plan.objective.release_id != objective.release_id
        or plan.status in (PlanStatus.UNAVAILABLE, PlanStatus.INCOMPLETE)
        or plan.checkpoint is None
        or not plan.blocks
        or plan.blocks[-1].reference != plan.checkpoint
        for plan in subconcept_plans
    ):
        raise ValueError(
            "Each sub-concept needs a complete eligible plan and required checkpoint"
        )

    checks = intermediate_checks or {}
    entries: list[JourneyEntry] = []
    used: set[BlockReference] = set()
    completed: set[BlockReference] = set()
    for plan in subconcept_plans:
        refs = [block.reference for block in plan.blocks]
        for block in plan.blocks[:-1]:
            if block.reference in used:
                raise ValueError("A learning block cannot be reused within a journey")
            used.add(block.reference)
            if block.completed:
                completed.add(block.reference)
            entries.append(
                JourneyEntry(
                    plan.objective.objective_id,
                    block.reference,
                    JourneyStage.LEARNING_BLOCK,
                    False,
                )
            )
            for check in checks.get(block.reference.content_revision, ()):
                if (
                    check.kind is not BlockKind.PRACTICE_CHECKPOINT
                    or check.template_version != 1
                    or check in used
                ):
                    raise ValueError(
                        "An intermediate check must be unique and supported"
                    )
                used.add(check)
                entries.append(
                    JourneyEntry(
                        plan.objective.objective_id,
                        check,
                        JourneyStage.INTERMEDIATE_CHECK,
                        False,
                    )
                )
        checkpoint = plan.checkpoint
        if checkpoint is None or checkpoint in used:
            raise ValueError("Each sub-concept needs its own required checkpoint")
        used.add(checkpoint)
        if plan.blocks[-1].completed:
            completed.add(checkpoint)
        entries.append(
            JourneyEntry(
                plan.objective.objective_id,
                checkpoint,
                JourneyStage.SUBCONCEPT_CHECKPOINT,
                True,
            )
        )
        if refs[-1] != checkpoint:
            raise ValueError("Required sub-concept checkpoint ordering is invalid")

    if whole_concept_checkpoint in used:
        raise ValueError("The whole-concept check must have its own reference")
    entries.append(
        JourneyEntry(
            objective.objective_id,
            whole_concept_checkpoint,
            JourneyStage.WHOLE_CONCEPT_CHECKPOINT,
            True,
        )
    )
    return LearningJourney(objective, tuple(entries), frozenset(completed), 1)


def complete_fixture_entry(
    journey: LearningJourney,
    reference: BlockReference,
    *,
    expected_revision: int,
) -> LearningJourney:
    """Advance the synthetic planner only; this records no answer, mastery or evidence."""
    if (
        expected_revision != journey.revision
        or journey.active is None
        or journey.active.reference != reference
    ):
        raise ValueError("Completion does not match the current journey step")
    return replace(
        journey,
        revision=journey.revision + 1,
        completed=journey.completed | {reference},
    )


def begin_fixture_remediation(
    journey: LearningJourney, objective_id: str
) -> LearningJourney:
    if (
        journey.active is None
        or not objective_id
        or objective_id == journey.objective.objective_id
        or journey.remediation_objective_id
    ):
        raise ValueError("Remediation cannot be started from this journey state")
    return replace(
        journey,
        revision=journey.revision + 1,
        remediation_objective_id=objective_id,
        return_reference=journey.active.reference,
    )


def return_from_fixture_remediation(journey: LearningJourney) -> LearningJourney:
    if journey.remediation_objective_id is None or journey.return_reference is None:
        raise ValueError("There is no saved learning position to restore")
    return replace(
        journey,
        revision=journey.revision + 1,
        remediation_objective_id=None,
        return_reference=None,
    )
