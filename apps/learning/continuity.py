"""Phase 6 learning continuity: saved resume positions and evidence-based session summaries.

A `LearningPosition` records where the learner was (session, concept, step); it holds no academic
evidence. Every resume destination is rebuilt from the current published release, the learner's
active enrollment and their own records, and is refused (with a safe fallback) when the saved place
no longer exists. A session summary reads only persisted evidence and diagnosis episodes; there is no
approved activity-completion policy, so a session is never reported complete.
"""

from urllib.parse import quote, urlencode

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.permissions import IsCourseStudent, require_active_consent
from apps.core.middleware import tenant_context
from apps.learning.api import NotPublished, parse
from apps.learning.domain.prerequisites import hierarchy
from apps.learning.learning_page import ClosedRequest, active_learner, load_course
from apps.learning.lectures import academic_order, lecture_concepts, lecture_pages
from apps.learning.models import (
    LEARNING_STEPS,
    DiagnosisEpisode,
    InteractionEvent,
    LearningPosition,
)

COVERED_EVENTS = ("answer_submitted", "hint_requested", "explanation_shown")
MAX_ACTIONS = 6


class PositionRequest(ClosedRequest):
    lecture_key = serializers.CharField(max_length=160)
    concept_id = serializers.CharField(max_length=160)
    via_concept_id = serializers.CharField(max_length=160, required=False, allow_null=True)
    step = serializers.ChoiceField(choices=LEARNING_STEPS, required=False, default="explanation")


def course_href(course_id):
    return f"/student/courses/{quote(course_id, safe='')}"


def lecture_href(course_id, key, concept_id=None, via=None, step=None):
    params = {}
    if concept_id:
        params["concept"] = concept_id
    if via:
        params["via"] = via
    if step == "understanding_check":
        params["learning_step"] = "check"
    base = f"{course_href(course_id)}/lectures/{quote(key, safe='')}"
    return f"{base}?{urlencode(params)}" if params else base


def practice_href(course_id, objective_id):
    return f"{course_href(course_id)}/practice?{urlencode({'objective': objective_id})}"


def course_lectures(course_id, course, pages=None):
    """The course's published sessions in academic order, each with every concept it teaches (once)."""
    if pages is None:
        with tenant_context():
            pages = lecture_pages(course_id)
    nested = hierarchy(list(course.concepts), course.part_of)
    lectures = academic_order(course_id, lecture_concepts([course.concepts[cid] for cid in nested], pages))
    for lecture in lectures:
        ids = []
        for parent in lecture["concept_ids"]:
            for cid in (parent, *(entry["concept_id"] for entry in nested[parent])):
                if cid not in ids:
                    ids.append(cid)
        lecture["all_concepts"] = ids
    return lectures


def open_episode(learner, course, objective_id):
    return DiagnosisEpisode.objects.filter(
        learner=learner, course_id=learner.course_id, release_id=course.release_id, target_objective_id=objective_id,
    ).exclude(stage="closed").order_by("-created_at", "-id").first()


def destination(learner, course_id, course, lectures, position):
    """A validated resume destination for one saved position, or an explained unavailable state."""
    saved = {"lecture_key": position.lecture_key, "concept_id": position.concept_id, "step": position.step,
             "updated_at": position.updated_at}
    lecture = next((item for item in lectures if item["key"] == position.lecture_key), None)
    if lecture is None:
        return {**saved, "status": "unavailable", "reason": "session_unavailable", "fallback_href": course_href(course_id)}
    if position.concept_id not in lecture["all_concepts"]:
        return {**saved, "status": "unavailable", "reason": "concept_unavailable", "lecture_title": lecture["title"],
                "fallback_href": lecture_href(course_id, lecture["key"])}
    via = position.via_concept_id if position.via_concept_id in lecture["concept_ids"] else None
    state = course.state(position.concept_id)
    episode = open_episode(learner, course, state["objective_id"])
    return {
        **saved,
        "status": "available",
        "lecture_title": lecture["title"],
        "concept": {"concept_id": state["concept_id"], "objective_id": state["objective_id"], "label": state["label"]},
        "release_changed": position.release_id != course.release_id,
        "intervention": {"episode_id": str(episode.pk), "stage": episode.stage,
                         "prerequisite": course.state(course.concept_of[episode.prerequisite_objective_id])["label"]
                         if episode.prerequisite_objective_id in course.concept_of else None} if episode else None,
        "href": lecture_href(course_id, lecture["key"], position.concept_id, via, position.step),
    }


def resume_for(learner, course_id, course=None, pages=None):
    """The latest saved place in this course, validated now; None when nothing was saved."""
    position = LearningPosition.objects.filter(learner=learner, course_id=course_id).order_by("-updated_at", "-id").first()
    if position is None:
        return None
    if course is None:
        try:
            course = load_course(course_id, learner)
        except NotPublished:
            course = None
    if course is None:
        return {"lecture_key": position.lecture_key, "concept_id": position.concept_id, "step": position.step,
                "updated_at": position.updated_at, "status": "unavailable", "reason": "not_published",
                "fallback_href": course_href(course_id)}
    return destination(learner, course_id, course, course_lectures(course_id, course, pages), position)


class PositionView(AccountAPIView):
    """GET: the validated resume destination and each session's saved place. PUT: save the current place."""

    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        lectures = course_lectures(course_id, course)
        positions = LearningPosition.objects.filter(learner=learner, course_id=course_id).order_by("-updated_at", "-id")
        sessions = {position.lecture_key: destination(learner, course_id, course, lectures, position) for position in positions}
        latest = positions.first()
        return Response({"resume": sessions[latest.lecture_key] if latest else None, "sessions": sessions})

    @transaction.atomic
    def put(self, request, course_id):
        data = parse(PositionRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        lecture = next((item for item in course_lectures(course_id, course) if item["key"] == data["lecture_key"]), None)
        if lecture is None or data["concept_id"] not in lecture["all_concepts"]:
            raise Http404
        via = data.get("via_concept_id")
        if via is not None and via not in lecture["concept_ids"]:
            raise Http404
        position, _ = LearningPosition.objects.update_or_create(
            learner=learner, lecture_key=lecture["key"],
            defaults={"course_id": course_id, "release_id": course.release_id, "concept_id": data["concept_id"],
                      "via_concept_id": via, "step": data["step"], "updated_at": timezone.now()},
        )
        return Response(destination(learner, course_id, course, [lecture], position))


def session_summary(learner, course_id, course, lecture):
    """What the persisted evidence says about one session. Reaching its last concept proves nothing."""
    ids = lecture["all_concepts"]
    states = [course.state(cid) for cid in ids]
    objectives = {state["objective_id"]: state for state in states}
    touched = set(InteractionEvent.objects.filter(
        learner=learner, course_id=course_id, event_type__in=COVERED_EVENTS, objective_id__in=list(objectives),
    ).values_list("objective_id", flat=True).distinct())
    latest = {}
    for episode in DiagnosisEpisode.objects.filter(
        learner=learner, course_id=course_id, release_id=course.release_id, target_objective_id__in=list(objectives),
    ).order_by("created_at", "id"):
        latest[(episode.target_objective_id, episode.prerequisite_objective_id)] = episode

    def prerequisite(episode):
        cid = course.concept_of.get(episode.prerequisite_objective_id)
        return course.state(cid) if cid else {"objective_id": episode.prerequisite_objective_id}

    gaps = [episode for episode in latest.values() if episode.outcome == "confirmed" and episode.reassessment != "cleared"]
    gap_items = [{
        "episode_id": str(episode.pk), "target": objectives[episode.target_objective_id], "prerequisite": prerequisite(episode),
        "stage": episode.stage, "open": episode.stage != "closed",
        "pending_reassessment": episode.stage in ("remediating", "reassessing"),
        "href": lecture_href(course_id, lecture["key"], objectives[episode.target_objective_id]["concept_id"]),
    } for episode in gaps]

    actions = []
    for gap in gap_items:
        if gap["open"]:
            actions.append({"kind": "continue_check", "concept": gap["target"], "prerequisite": gap["prerequisite"], "href": gap["href"]})
        elif "concept_id" in gap["prerequisite"]:
            actions.append({"kind": "review_prerequisite", "concept": gap["prerequisite"], "prerequisite": None,
                            "href": practice_href(course_id, gap["prerequisite"]["objective_id"])})
    for state in states:
        if state["evidence_band"] == "developing":
            actions.append({"kind": "practice", "concept": state, "prerequisite": None, "href": practice_href(course_id, state["objective_id"])})
    for state in states:
        if state["evidence_band"] in ("not_assessed", "insufficient_evidence"):
            actions.append({"kind": "check_understanding", "concept": state, "prerequisite": None,
                            "href": lecture_href(course_id, lecture["key"], state["concept_id"], step="understanding_check")})

    def bucket(predicate):
        return [state for state in states if predicate(state)]

    return {
        "lecture": {"key": lecture["key"], "title": lecture["title"], "session_type": lecture["session_type"]},
        "release_id": course.release_id,
        "total": len(states),
        "covered": bucket(lambda state: state["objective_id"] in touched),
        "assessed": bucket(lambda state: state["evidence_band"] != "not_assessed"),
        "mastered": bucket(lambda state: state["evidence_band"] == "mastered"),
        "not_assessed": bucket(lambda state: state["evidence_band"] == "not_assessed"),
        "unresolved_gaps": gap_items,
        "pending_reassessment": [gap for gap in gap_items if gap["pending_reassessment"]],
        "recommended_actions": actions[:MAX_ACTIONS],
        # No approved activity-completion policy exists, so completion is never inferred (spec §35).
        "completion": {"status": "not_recorded", "policy": None},
    }


class SessionSummaryView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id, key):
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        lecture = next((item for item in course_lectures(course_id, course) if item["key"] == key), None)
        if lecture is None:
            raise Http404
        return Response(session_summary(learner, course_id, course, lecture))
