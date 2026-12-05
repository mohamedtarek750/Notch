"""Deterministic, in-memory fixture plans and meaningful-event replanning."""

from dataclasses import dataclass, field, replace
from enum import StrEnum
from uuid import UUID

from apps.learning.learning_blocks import BlockKind
from apps.learning.personalization import ObjectiveRef
from apps.learning.presentation_ranking import (
    BlockReference,
    FixtureRanking,
    RankingReason,
)

ORCHESTRATION_VERSION = "development-sequence-v1"


class Stage(StrEnum):
    INTRODUCTION = "introduction"
    APPLICATION = "application"
    CHECKPOINT = "checkpoint"


STAGES = {
    BlockKind.EXPLANATION: Stage.INTRODUCTION,
    BlockKind.VISUAL_EXPLANATION: Stage.INTRODUCTION,
    BlockKind.WORKED_EXAMPLE: Stage.INTRODUCTION,
    BlockKind.SIMULATION: Stage.APPLICATION,
    BlockKind.GUIDED_EXERCISE: Stage.APPLICATION,
    BlockKind.PRACTICE_CHECKPOINT: Stage.CHECKPOINT,
}
REQUIRED_STAGES = frozenset({Stage.INTRODUCTION, Stage.CHECKPOINT})


class PlanStatus(StrEnum):
    READY = "ready"
    INCOMPLETE = "incomplete"
    UNAVAILABLE = "unavailable"
    COMPLETE = "complete"


class EventTrigger(StrEnum):
    PRESENTATION_REQUEST = "presentation_request"
    ACADEMIC_CONTEXT_CHANGED = "academic_context_changed"
    REMEDIATION_RETURN = "remediation_return"
    DIFFICULTY_EVIDENCE = "difficulty_evidence"
    AUTHORIZATION_CHANGED = "authorization_changed"


class SelectionReason(StrEnum):
    PRESERVED = "preserved"
    REQUIRED_CHECKPOINT = "required_checkpoint"
    TEMPORARY_REQUEST = "temporary_request"
    WEIGHTED_SIGNALS = "weighted_signals"
    PEDAGOGICAL_DEFAULT = "pedagogical_default"


@dataclass(frozen=True)
class PlannedBlock:
    reference: BlockReference
    reason: SelectionReason
    completed: bool = False


@dataclass(frozen=True)
class LearningPlan:
    experience_id: str
    learner_id: UUID
    session_id: UUID | None
    objective: ObjectiveRef
    ranking_version: str
    orchestration_version: str
    revision: int
    status: PlanStatus
    blocks: tuple[PlannedBlock, ...]
    active: BlockReference | None
    checkpoint: BlockReference | None
    missing_required_stages: frozenset[Stage]
    trigger: EventTrigger | None
    invalidated: frozenset[BlockReference] = frozenset()
    processed_events: frozenset[str] = frozenset()
    fixture_only: bool = field(default=True, init=False)


def _state(
    selected: dict[Stage, PlannedBlock],
) -> tuple[
    tuple[PlannedBlock, ...],
    BlockReference | None,
    BlockReference | None,
    frozenset[Stage],
    PlanStatus,
]:
    blocks = tuple(selected[stage] for stage in Stage if stage in selected)
    checkpoint = selected.get(Stage.CHECKPOINT)
    missing = REQUIRED_STAGES.difference(selected)
    if Stage.INTRODUCTION in missing:
        status = PlanStatus.UNAVAILABLE
        active = None
    else:
        active = next(
            (block.reference for block in blocks if not block.completed), None
        )
        if missing:
            status = PlanStatus.INCOMPLETE
        else:
            status = PlanStatus.READY if active else PlanStatus.COMPLETE
    return blocks, active, checkpoint.reference if checkpoint else None, missing, status


def _select(
    ranking: FixtureRanking,
    preserved: dict[Stage, PlannedBlock],
    *,
    reached_checkpoint: bool = False,
) -> dict[Stage, PlannedBlock]:
    selected = dict(preserved)
    for block in ranking.blocks:
        stage = STAGES[block.reference.kind]
        if stage in selected:
            continue
        # Once the learner has progressed past an optional slot, keep it skipped.
        if stage not in REQUIRED_STAGES and reached_checkpoint:
            continue
        reason = (
            SelectionReason.REQUIRED_CHECKPOINT
            if stage is Stage.CHECKPOINT
            else SelectionReason(block.reason.value)
        )
        selected[stage] = PlannedBlock(block.reference, reason)
    return selected


def plan_fixture_experience(
    experience_id: str, ranking: FixtureRanking
) -> LearningPlan:
    if not experience_id:
        raise ValueError("An experience reference is required")
    context = ranking.context
    blocks, active, checkpoint, missing, status = _state(_select(ranking, {}))
    return LearningPlan(
        experience_id,
        context.learner_id,
        context.session_id,
        context.objective,
        ranking.policy_version,
        ORCHESTRATION_VERSION,
        1,
        status,
        blocks,
        active,
        checkpoint,
        missing,
        None,
    )


def record_block_completion(
    plan: LearningPlan,
    reference: BlockReference,
    *,
    expected_revision: int,
) -> LearningPlan:
    """Project trusted completion. Independent practice completion must come from Person 1."""
    if (
        plan.active is None
        or expected_revision != plan.revision
        or plan.active != reference
    ):
        raise ValueError("Completion does not match the current plan and block")
    selected = {
        STAGES[block.reference.kind]: replace(block, completed=True)
        if block.reference == reference
        else block
        for block in plan.blocks
    }
    blocks, active, _, _, status = _state(selected)
    return replace(
        plan, revision=plan.revision + 1, blocks=blocks, active=active, status=status
    )


@dataclass(frozen=True)
class ReplanEvent:
    event_id: str
    experience_id: str
    expected_revision: int
    trigger: EventTrigger
    replace_active: bool = False

    def __post_init__(self):
        if (
            not self.event_id
            or not self.experience_id
            or type(self.expected_revision) is not int
            or self.expected_revision < 1
            or not isinstance(self.trigger, EventTrigger)
        ):
            raise ValueError("Invalid meaningful event")
        if (
            self.replace_active
            and self.trigger is not EventTrigger.PRESENTATION_REQUEST
        ):
            raise ValueError("Active replacement requires a presentation request")


class ReplanDisposition(StrEnum):
    APPLIED = "applied"
    DUPLICATE = "duplicate"
    STALE = "stale"


@dataclass(frozen=True)
class ReplanResult:
    plan: LearningPlan
    disposition: ReplanDisposition


def _can_replace_active(
    block: PlannedBlock, ranking: FixtureRanking, event: ReplanEvent
) -> bool:
    if not event.replace_active:
        return False
    stage = STAGES[block.reference.kind]
    return stage is not Stage.CHECKPOINT and any(
        STAGES[other.reference.kind] is stage
        and other.reference != block.reference
        and other.reason is RankingReason.TEMPORARY_REQUEST
        for other in ranking.blocks
    )


def replan_fixture_experience(
    plan: LearningPlan,
    event: ReplanEvent,
    current: FixtureRanking,
) -> ReplanResult:
    """Replan from a fresh eligibility snapshot; even stale events cannot retain revoked blocks."""
    context = current.context
    if (
        event.experience_id != plan.experience_id
        or (context.learner_id, context.session_id)
        != (plan.learner_id, plan.session_id)
        or (context.objective.course_id, context.objective.objective_id)
        != (plan.objective.course_id, plan.objective.objective_id)
    ):
        raise ValueError("Replan scope does not match the experience")

    available = {block.reference for block in current.blocks}
    release_changed = context.objective.release_id != plan.objective.release_id
    valid = tuple(
        block
        for block in plan.blocks
        if not release_changed and block.reference in available
    )
    invalidated = frozenset(block.reference for block in plan.blocks) - {
        block.reference for block in valid
    }
    disposition = ReplanDisposition.APPLIED
    if event.event_id in plan.processed_events:
        disposition = ReplanDisposition.DUPLICATE
    elif event.expected_revision != plan.revision:
        disposition = ReplanDisposition.STALE

    if disposition is not ReplanDisposition.APPLIED:
        if not invalidated and not release_changed:
            return ReplanResult(plan, disposition)
        # Suppress revoked selections immediately. A fresh event may fill the vacant slots.
        selected = {STAGES[block.reference.kind]: block for block in valid}
        trigger = EventTrigger.AUTHORIZATION_CHANGED
        processed = plan.processed_events
    else:
        checkpoint_reached = any(
            block.reference.kind is BlockKind.PRACTICE_CHECKPOINT
            and (block.completed or block.reference == plan.active)
            for block in valid
        )
        selected = {
            STAGES[block.reference.kind]: replace(
                block, reason=SelectionReason.PRESERVED
            )
            for block in valid
            if block.completed
            or block.reference.kind is BlockKind.PRACTICE_CHECKPOINT
            or (
                block.reference == plan.active
                and not _can_replace_active(block, current, event)
            )
        }
        selected = _select(
            current,
            selected,
            reached_checkpoint=checkpoint_reached,
        )
        trigger = event.trigger
        processed = plan.processed_events | {event.event_id}

    blocks, active, checkpoint, missing, status = _state(selected)
    return ReplanResult(
        replace(
            plan,
            objective=context.objective,
            ranking_version=current.policy_version,
            revision=plan.revision + 1,
            blocks=blocks,
            active=active,
            checkpoint=checkpoint,
            missing_required_stages=missing,
            status=status,
            trigger=trigger,
            invalidated=invalidated,
            processed_events=processed,
        ),
        disposition,
    )
