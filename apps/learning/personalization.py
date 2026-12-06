"""Internal Phase 1 context and eligibility. No HTTP or content delivery entry point."""

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal
from uuid import UUID

from django.http import Http404
from rest_framework.exceptions import NotAuthenticated

from apps.accounts.api import onboarding_for, preferences_for
from apps.accounts.models import Account
from apps.accounts.permissions import ConsentRequired, require_active_consent
from apps.accounts.services import course_access
from apps.core.middleware import tenant_context
from apps.learning.api import NotPublished
from apps.learning.learning_blocks import (
    Accessibility,
    BlockKind,
    block_definition,
)
from apps.learning.learning_page import active_learner, assess, load_course
from apps.learning.models import LearningSession
from apps.reference.models import RefEvidenceChunk, RefExamSession, RefMaterialVersion

Presentation = Literal["short", "detailed", "steps", "example"]


@dataclass(frozen=True)
class ObjectiveRef:
    course_id: str
    release_id: str
    objective_id: str


@dataclass(frozen=True)
class KnowledgeContext:
    concept_id: str
    mastery_estimate: float | None
    independent_families: int
    evidence_band: str
    recommended_action: str
    reason_code: str


@dataclass(frozen=True)
class SavedPreferences:
    presentation: Presentation | None = None
    lesson_language: Literal["ar", "en", "mixed"] | None = None
    ui_language: Literal["ar", "en"] | None = None
    onboarding: dict[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class PersonalizationContext:
    learner_id: UUID
    session_id: UUID | None
    objective: ObjectiveRef
    knowledge: KnowledgeContext
    preferences: SavedPreferences
    temporary_presentation: Presentation | None
    objective_evidence_ids: frozenset[str]
    effectiveness: None = None  # No approved effectiveness projection exists yet.


def build_context(
    account: Account,
    course_id: str,
    objective_id: str,
    *,
    session_id: UUID | None = None,
    temporary_presentation: Presentation | None = None,
) -> PersonalizationContext:
    """Project current state without opening a session or writing academic evidence."""
    if not account or not account.is_authenticated:
        raise NotAuthenticated()
    course_access(account, course_id, "student")
    learner = active_learner(account, course_id)
    sessions = LearningSession.objects.filter(
        learner=learner, course_id=course_id, ended_at__isnull=True
    )
    if session_id is not None:
        sessions = sessions.filter(pk=session_id)
    current_session = (
        sessions.order_by("started_at", "id").values_list("id", flat=True).first()
    )
    if session_id is not None and current_session is None:
        raise Http404
    if temporary_presentation is not None and (
        current_session is None
        or temporary_presentation not in ("short", "detailed", "steps", "example")
    ):
        raise ValueError(
            "Temporary presentation requires an active session and a supported choice"
        )

    course = load_course(course_id, learner)
    concept_id = course.concept(objective_id)
    state = course.state(concept_id)
    _, advice = assess(course, learner, course_id, concept_id)
    return PersonalizationContext(
        learner_id=learner.pk,
        session_id=current_session,
        objective=ObjectiveRef(course_id, course.release_id, objective_id),
        knowledge=KnowledgeContext(
            concept_id,
            state["p_mastery"] if state["n_evidence"] else None,
            state["n_evidence"],
            state["evidence_band"],
            advice["action"],
            advice["reason_code"],
        ),
        preferences=SavedPreferences(**preferences_for(account), onboarding=onboarding_for(account)["draft"]),
        temporary_presentation=temporary_presentation,
        objective_evidence_ids=frozenset(course.concepts[concept_id].evidenceIds),
    )


class Approval(StrEnum):
    PENDING = "pending"
    REJECTED = "rejected"
    APPROVED = "approved"


@dataclass(frozen=True)
class ContentCandidate:
    """Internal projection of a reviewed configuration, never a client authorization input."""

    objective: ObjectiveRef
    kind: BlockKind
    version: int
    configuration: object
    approval: Approval
    evidence_ids: frozenset[str]
    fixture_only: bool = True
    requires_model: bool = False


class EligibilityReason(StrEnum):
    ELIGIBLE = "eligible"
    SCOPE_UNAVAILABLE = "scope_unavailable"
    RELEASE_UNAVAILABLE = "release_unavailable"
    OBJECTIVE_MISMATCH = "objective_mismatch"
    FIXTURE_ONLY = "fixture_only"
    NOT_APPROVED = "not_approved"
    TEMPLATE_UNSUPPORTED = "template_unsupported"
    INVALID_CONFIGURATION = "invalid_configuration"
    ACADEMIC_CONSTRAINT = "academic_constraint"
    CONSENT_REQUIRED = "consent_required"
    PROTECTED_EXAM = "protected_exam"
    SOURCE_UNAVAILABLE = "source_unavailable"
    RENDERER_UNAVAILABLE = "renderer_unavailable"
    ACCESSIBILITY_UNSUPPORTED = "accessibility_unsupported"


@dataclass(frozen=True)
class Eligibility:
    reason: EligibilityReason

    @property
    def eligible(self) -> bool:
        return self.reason is EligibilityReason.ELIGIBLE


def _sources_authorized(
    context: PersonalizationContext, candidate: ContentCandidate
) -> bool:
    ids = candidate.evidence_ids
    if not ids or not ids <= context.objective_evidence_ids:
        return False
    course_id = context.objective.course_id
    with tenant_context():
        versions = RefMaterialVersion.objects.filter(
            course_id=course_id,
            current_version=True,
            status="published",
            rights__displayExcerpt=True,
        )
        if candidate.requires_model:
            versions = versions.filter(rights__sendToModel=True)
        approved = RefEvidenceChunk.objects.filter(
            course_id=course_id,
            status="approved",
            id__in=ids,
            version_id__in=versions.values("id"),
        ).values_list("id", flat=True)
        return set(approved) == ids


def candidate_contract_reason(
    objective: ObjectiveRef,
    candidate: ContentCandidate,
    allowed_kinds: frozenset[BlockKind],
) -> EligibilityReason:
    """Shared academic and schema gates. Authorization is checked separately."""
    if candidate.objective != objective:
        return EligibilityReason.OBJECTIVE_MISMATCH
    if candidate.approval != Approval.APPROVED:
        return EligibilityReason.NOT_APPROVED
    definition = block_definition(candidate.kind, candidate.version)
    if definition is None:
        return EligibilityReason.TEMPLATE_UNSUPPORTED
    if not definition.accepts(candidate.configuration):
        return EligibilityReason.INVALID_CONFIGURATION
    if candidate.kind not in allowed_kinds or (
        candidate.kind == BlockKind.SIMULATION
        and (objective.course_id, objective.objective_id)
        != ("CET351", "recall.calculate")
    ):
        return EligibilityReason.ACADEMIC_CONSTRAINT
    return EligibilityReason.ELIGIBLE


def evaluate_live_candidate(
    account: Account,
    course_id: str,
    objective_id: str,
    candidate: ContentCandidate,
    *,
    allowed_kinds: frozenset[BlockKind],
    required_accessibility: frozenset[Accessibility] = frozenset(),
) -> Eligibility:
    """Check current authorization and configuration, returning only an internal reason code."""
    reason = EligibilityReason
    try:
        context = build_context(account, course_id, objective_id)
    except Http404, NotAuthenticated:
        return Eligibility(reason.SCOPE_UNAVAILABLE)
    except NotPublished:
        return Eligibility(reason.RELEASE_UNAVAILABLE)
    if candidate.objective != context.objective:
        return Eligibility(reason.OBJECTIVE_MISMATCH)
    if candidate.fixture_only:
        return Eligibility(reason.FIXTURE_ONLY)
    contract_reason = candidate_contract_reason(
        context.objective, candidate, allowed_kinds
    )
    if contract_reason != reason.ELIGIBLE:
        return Eligibility(contract_reason)
    with tenant_context():
        protected_exam = RefExamSession.objects.filter(
            user_id=account.ref_user_id,
            course_id=course_id,
            protected=True,
            status="active",
            ended_at__isnull=True,
        ).exists()
    if protected_exam:
        return Eligibility(reason.PROTECTED_EXAM)
    if candidate.requires_model:
        try:
            require_active_consent(account, course_id)
        except ConsentRequired:
            return Eligibility(reason.CONSENT_REQUIRED)
        except Http404:
            return Eligibility(reason.SCOPE_UNAVAILABLE)
    if not _sources_authorized(context, candidate):
        return Eligibility(reason.SOURCE_UNAVAILABLE)
    definition = block_definition(candidate.kind, candidate.version)
    assert definition is not None  # The shared template contract already passed.
    if not definition.renderer_available:
        return Eligibility(reason.RENDERER_UNAVAILABLE)
    if (
        not (definition.required_accessibility | required_accessibility)
        <= definition.renderer_accessibility
    ):
        return Eligibility(reason.ACCESSIBILITY_UNSUPPORTED)
    return Eligibility(reason.ELIGIBLE)
