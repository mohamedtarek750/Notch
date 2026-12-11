"""Phase 5 student diagnosis, remediation and reassessment (APPROVED_DECISIONS §1).

A durable `DiagnosisEpisode` binds the learner, release, original target, prerequisite and depth.
Items come from the existing approved practice bank through `deliver_practice` and are graded by the
existing attempts endpoint; only deliveries bound to the episode, answered independently, can drive an
outcome. The outcome policy is `apps.learning.domain.diagnosis` (D43 levels only, no new cutoffs).
Everything is advisory: the learner may exit at any time and keeps access to the original target.
"""

from django.db import IntegrityError, transaction
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.permissions import IsCourseStudent, require_active_consent
from apps.core.middleware import tenant_context
from apps.learning.api import (
    ContentConflict,
    deliver_practice,
    has_unseen_practice,
    own_learner,
    parse,
)
from apps.learning.domain import diagnosis as policy
from apps.learning.learning_page import ClosedRequest, active_learner, load_course
from apps.learning.models import DiagnosisEpisode, InteractionEvent
from apps.reference.records import RecordRepository


class EpisodeStart(ClosedRequest):
    target_objective_id = serializers.CharField(max_length=160)
    prerequisite_objective_id = serializers.CharField(max_length=160)
    trigger = serializers.ChoiceField(choices=["proactive", "reactive"], required=False, default="proactive")
    parent_id = serializers.UUIDField(required=False)


class EpisodeQuery(ClosedRequest):
    target_objective_id = serializers.CharField(max_length=160)


class EpisodeClosed(APIException):
    status_code = 409
    default_code = "episode_closed"
    default_detail = "This check has ended."


def stage_answers(episode, stage):
    """Independent (unassisted) answers to deliveries bound to the episode for one stage."""
    bound = [entry["delivery_id"] for entry in episode.deliveries if entry["stage"] == stage]
    if not bound:
        return 0
    return InteractionEvent.objects.filter(
        learner=episode.learner, event_type="answer_submitted", delivery_id__in=bound, assisted_at_submission=False,
    ).count()


def answered(episode, stage):
    bound = [entry["delivery_id"] for entry in episode.deliveries if entry["stage"] == stage]
    return InteractionEvent.objects.filter(learner=episode.learner, event_type="answer_submitted", delivery_id__in=bound).count()


def close(episode, now, **changes):
    for key, value in changes.items():
        setattr(episode, key, value)
    episode.stage = policy.CLOSED
    episode.closed_at = episode.updated_at = now
    episode.save()


def current_course(episode):
    """The course graph, or None when the published release changed (the episode is then closed)."""
    course = load_course(episode.course_id, episode.learner)
    if course.release_id != episode.release_id:
        if episode.stage != policy.CLOSED:
            close(episode, timezone.now(), exit_reason=policy.RELEASE_CHANGED)
        return None
    return course


def nested_candidates(course, episode):
    """Direct prerequisites of the checked concept that may be checked one level deeper."""
    if episode.stage not in (policy.DIAGNOSING, policy.REMEDIATING) or episode.depth >= policy.POLICY.max_depth:
        return []
    prerequisite = course.concept_of.get(episode.prerequisite_objective_id)
    target = course.concept_of.get(episode.target_objective_id)
    return [course.state(src) for src, dst in sorted(course.prerequisites)
            if dst == prerequisite and src != target and course.warning(src) is not None]


def serialize(episode, course):
    def state(objective):
        concept = course.concept_of.get(objective) if course else None
        return course.state(concept) if concept else {"objective_id": objective}

    return {
        "id": str(episode.pk),
        "target": state(episode.target_objective_id),
        "prerequisite": state(episode.prerequisite_objective_id),
        "parent_id": str(episode.parent_id) if episode.parent_id else None,
        "depth": episode.depth,
        "trigger": episode.trigger,
        "stage": episode.stage,
        "outcome": episode.outcome,
        "reassessment": episode.reassessment,
        "exit_reason": episode.exit_reason,
        "answers": {stage: answered(episode, stage) for stage in (policy.DIAGNOSING, policy.REMEDIATING, policy.REASSESSING)},
        "nested_candidates": nested_candidates(course, episode) if course else [],
        "policy_version": episode.policy_version,
        "created_at": episode.created_at,
        "closed_at": episode.closed_at,
    }


def own_episode(learner, course_id, episode_id):
    episode = DiagnosisEpisode.objects.select_for_update().filter(pk=episode_id, learner=learner, course_id=course_id).first()
    if not episode:
        raise Http404
    return episode


def open_episode(learner, course, course_id, target_objective_id, prerequisite_objective_id, trigger, parent, depth):
    """Resume the learner's open check of this prerequisite for this target, or start one. Returns (episode, created)."""
    existing = DiagnosisEpisode.objects.filter(
        learner=learner, target_objective_id=target_objective_id, prerequisite_objective_id=prerequisite_objective_id,
    ).exclude(stage=policy.CLOSED).first()
    if existing and current_course(existing) is not None:
        return existing, False
    try:
        with transaction.atomic():
            episode = DiagnosisEpisode.objects.create(
                learner=learner, course_id=course_id, release_id=course.release_id,
                target_objective_id=target_objective_id, prerequisite_objective_id=prerequisite_objective_id,
                parent=parent, depth=depth, trigger=trigger, policy_version=policy.POLICY.version,
            )
    except IntegrityError:
        raise ContentConflict("A check for this prerequisite is already in progress.") from None
    return episode, True


class DiagnosisView(AccountAPIView):
    """GET: the learner's episodes for one original target. POST: start (or resume) a check."""

    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        data = parse(EpisodeQuery, request.query_params.dict())
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        course.concept(data["target_objective_id"])
        episodes = DiagnosisEpisode.objects.filter(learner=learner, course_id=course_id, target_objective_id=data["target_objective_id"]).order_by("-created_at")[:20]
        current = [e for e in episodes if e.release_id == course.release_id]
        active = next((e for e in current if e.stage != policy.CLOSED), None)
        return Response({"active": serialize(active, course) if active else None, "episodes": [serialize(e, course) for e in current]})

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(EpisodeStart, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        course = load_course(course_id, learner)
        target = course.concept(data["target_objective_id"])
        prerequisite = course.concept_of.get(data["prerequisite_objective_id"])
        walk = {step["concept_id"]: step["depth"] for step in course.walk(target)}
        if prerequisite not in walk:
            raise ValidationError({"prerequisite_objective_id": ["Not a prerequisite of the target within two levels."]})
        parent = None
        if "parent_id" in data:
            parent = own_episode(learner, course_id, data["parent_id"])
            parent_concept = course.concept_of.get(parent.prerequisite_objective_id)
            direct = {src for src, dst in course.prerequisites if dst == parent_concept}
            error = policy.nesting_error(parent.depth, parent.stage == policy.CLOSED, prerequisite, direct, {target, parent_concept})
            if error or parent.target_objective_id != data["target_objective_id"] or parent.release_id != course.release_id:
                raise ValidationError({"parent_id": [error or "The parent check belongs to another concept or release."]})
        episode, created = open_episode(learner, course, course_id, data["target_objective_id"],
                                        data["prerequisite_objective_id"], data["trigger"], parent,
                                        parent.depth + 1 if parent else walk[prerequisite])
        return Response(serialize(episode, course), status=201 if created else 200)


class DiagnosisActionView(AccountAPIView):
    """POST practice | evaluate | reassess | exit on one of the learner's own episodes."""

    permission_classes = [IsCourseStudent]
    ACTIONS = ("practice", "evaluate", "reassess", "exit")

    @transaction.atomic
    def post(self, request, course_id, episode_id, action):
        if action not in self.ACTIONS:
            raise Http404
        if request.data:
            raise ValidationError({"detail": ["No body is accepted."]})
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        episode = own_episode(learner, course_id, episode_id)
        now = timezone.now()
        course = current_course(episode)
        if course is None:
            # The published release changed: the episode was closed without an outcome. Not an error
            # response, so the closure is kept; the learner starts a new check on the new release.
            return Response(serialize(episode, None))
        if episode.stage == policy.CLOSED:
            if action in ("exit", "evaluate"):
                return Response(serialize(episode, course))
            raise EpisodeClosed()
        if action == "exit":
            # Advisory override: the learner leaves; no outcome is invented.
            close(episode, now, exit_reason=policy.LEARNER_EXIT)
            return Response(serialize(episode, course))
        if action == "reassess":
            if episode.stage != policy.REMEDIATING:
                raise ValidationError({"detail": ["Reassessment follows remediation."]})
            episode.stage, episode.updated_at = policy.REASSESSING, now
            episode.save()
            return Response(serialize(episode, course))
        if action == "practice":
            with tenant_context():
                item, delivery = deliver_practice(learner, course_id, RecordRepository(), episode.prerequisite_objective_id)
            episode.deliveries = [*episode.deliveries, {"delivery_id": str(delivery.pk), "stage": episode.stage}]
            episode.updated_at = now
            episode.save()
            return Response({**item, "episode_id": str(episode.pk), "episode_stage": episode.stage})
        # evaluate
        concept = course.concept_of[episode.prerequisite_objective_id]
        state = course.state(concept)
        with tenant_context():
            exhausted = not has_unseen_practice(learner, course_id, RecordRepository(), episode.prerequisite_objective_id)
        evidence = policy.StageEvidence(stage_answers(episode, episode.stage), state["p_mastery"], state["n_evidence"], exhausted)
        moved = policy.advance(episode.stage, episode.outcome, episode.reassessment, evidence)
        if moved.stage == policy.CLOSED:
            close(episode, now, outcome=moved.outcome, reassessment=moved.reassessment)
        elif (moved.stage, moved.outcome, moved.reassessment) != (episode.stage, episode.outcome, episode.reassessment):
            episode.stage, episode.outcome, episode.reassessment, episode.updated_at = moved.stage, moved.outcome, moved.reassessment, now
            episode.save()
        return Response(serialize(episode, course))
