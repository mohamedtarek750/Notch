"""T-12 student learning page (D43): structure, readiness, next activity, warnings, explanations.

Every decision and reason is computed here from the published graph and the learner's
independent evidence; the client only displays it. Events carry ids, enums and numbers only (D9).
"""

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.errors import ForbiddenField
from apps.accounts.models import Learner
from apps.accounts.permissions import IsCourseStudent, require_active_consent
from apps.core.middleware import tenant_context
from apps.knowledge.ids import bank_objective_id
from apps.learning.api import (
    NotPublished,
    attempts_for,
    bilingual,
    check_tutor_result,
    existing_event,
    latest_published_release,
    open_session,
    own_learner,
    parse,
    path_data,
)
from apps.learning.domain.evidence import (
    REASONS,
    evidence_band,
    highest_level,
    is_struggling,
    next_activity,
    recommend,
    warning_level,
)
from apps.learning.domain.mastery import derive_objective
from apps.learning.domain.prerequisites import hierarchy, prerequisite_walk
from apps.learning.lectures import lecture_concepts, lecture_pages, lecture_upload
from apps.learning.models import InteractionEvent
from apps.learning.serializers import LearningRequest
from apps.reference.records import RecordRepository
from apps.staff.pdf_response import original_pdf_response

# The domain says `concept_support`; the API contract names that activity `explanation`.
ACTIVITY_NAMES = {"concept_support": "explanation"}
STYLES = ["default", "analogy", "step_by_step", "worked_example", "real_world", "summary"]


class ClosedRequest(LearningRequest):
    """Unknown keys are `forbidden_field`, as for answers: the client cannot add values."""

    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = set(data) - set(self.fields)
            if unknown:
                raise ForbiddenField({key: ["Forbidden field."] for key in sorted(unknown)}, code="forbidden")
        return super().to_internal_value(data)


class ReadinessQuery(ClosedRequest):
    objective_id = serializers.CharField(max_length=160)


class NextQuery(ClosedRequest):
    objective_id = serializers.CharField(max_length=160, required=False)


class WarningRequest(ClosedRequest):
    target_objective_id = serializers.CharField(max_length=160)
    prerequisite_objective_id = serializers.CharField(max_length=160)
    decision = serializers.ChoiceField(choices=["shown", "diagnostic_started", "overridden"])
    client_sequence = serializers.IntegerField(min_value=0)


class ExplanationRequest(ClosedRequest):
    job_id = serializers.UUIDField()
    objective_id = serializers.CharField(max_length=160)
    style = serializers.ChoiceField(choices=STYLES)
    regenerated = serializers.BooleanField(required=False, default=False)
    client_sequence = serializers.IntegerField(min_value=0)


class CourseGraph:
    """The published graph with D38 objective ids and the learner's mastery per concept."""

    def __init__(self, release, objectives, attempts, now):
        graph = release.data.graph
        self.release_id = release.id
        self.concepts = {concept.id: concept for concept in graph.concepts}
        catalog = {}
        for objective in objectives:
            if objective.data.conceptId:
                catalog.setdefault(objective.data.conceptId, objective.data.objectiveId)
        self.objective_of = {cid: catalog.get(cid) or bank_objective_id(cid) for cid in self.concepts}
        self.concept_of = {objective: cid for cid, objective in self.objective_of.items()}
        self.prerequisites = [(e.from_, e.to) for e in graph.edges if e.type == "prerequisite"]
        self.part_of = [(e.from_, e.to) for e in graph.edges if e.type == "part_of"]
        self.mastery = {cid: derive_objective(attempts, objective, now) for cid, objective in self.objective_of.items()}

    def concept(self, objective_id):
        if objective_id not in self.concept_of:
            raise Http404
        return self.concept_of[objective_id]

    def state(self, cid):
        """ConceptState (T-12 API brief)."""
        mastery = self.mastery[cid]
        n_evidence = mastery["independent_families"]
        return {
            "concept_id": cid,
            "objective_id": self.objective_of[cid],
            "label": bilingual(self.concepts[cid].label),
            "p_mastery": mastery["mastery_probability"],
            "n_evidence": n_evidence,
            "evidence_band": evidence_band(n_evidence, mastery["status"]),
        }

    def warning(self, cid):
        state = self.state(cid)
        return warning_level(state["p_mastery"], state["n_evidence"])

    def walk(self, target):
        return prerequisite_walk(target, self.prerequisites)


def active_learner(user, course_id):
    learner = Learner.objects.filter(account=user, course_id=course_id, status="active").first()
    if not learner:
        raise Http404
    return learner


def load_course(course_id, learner):
    with tenant_context():
        repo = RecordRepository()
        release = latest_published_release(repo, course_id)
        if release is None or not release.data.publishedAt:
            raise NotPublished()
        objectives = repo.list_objectives(course_id)
    return CourseGraph(release, objectives, attempts_for(learner, course_id), timezone.now())


def diagnosed_prerequisites(learner, course_id, target_objective, prerequisite_of):
    """Prerequisite concepts with a `diagnostic_started` warning for the target, and those answered since."""
    started = InteractionEvent.objects.filter(
        learner=learner, course_id=course_id, event_type="prerequisite_warning", objective_id=target_objective,
        payload__decision="diagnostic_started", payload__prerequisite_objective_id__in=list(prerequisite_of),
    ).values_list("payload__prerequisite_objective_id", "received_at")
    diagnosed, confirmed = set(), set()
    for objective, received_at in started:
        diagnosed.add(prerequisite_of[objective])
        answered = InteractionEvent.objects.filter(
            learner=learner, course_id=course_id, event_type="answer_submitted", objective_id=objective, received_at__gt=received_at,
        ).exclude(payload__context="posttest").exists()
        if answered:
            confirmed.add(prerequisite_of[objective])
    return diagnosed, confirmed


def assess(course, learner, course_id, target):
    """Bounded prerequisites with warnings, and the recommendation for the target."""
    prerequisites = [
        {**course.state(step["concept_id"]), "depth": step["depth"], "via": step["via"], "warning_level": course.warning(step["concept_id"])}
        for step in course.walk(target)
    ]
    prerequisite_of = {p["objective_id"]: p["concept_id"] for p in prerequisites}
    diagnosed, confirmed = diagnosed_prerequisites(learner, course_id, course.objective_of[target], prerequisite_of)
    return prerequisites, recommend(prerequisites, diagnosed, confirmed)


def node_state(course, cid):
    if course.state(cid)["evidence_band"] == "mastered":
        return "completed"
    direct = [src for src, dst in course.prerequisites if dst == cid]
    return "locked" if any(course.warning(src) == "significant" for src in direct) else "available"


def structure_node(course, cid, children):
    """A top-level concept with its sub-concepts at every depth.

    A shared sub-concept is the same concept under each parent: same id, objective, mastery and state.
    `sub_concept_coverage` is a derived count of mastered sub-concepts, each counted once; it is
    progress, not verified mastery of the parent, which stays the parent's own direct evidence.
    """
    subs = [
        {**course.state(entry["concept_id"]), "state": node_state(course, entry["concept_id"]),
         "parent_id": entry["parent_id"], "depth": entry["depth"], "parent_ids": entry["parent_ids"],
         "shared": len(entry["parent_ids"]) > 1}
        for entry in children
    ]
    return {
        **course.state(cid),
        "state": node_state(course, cid),
        "scope": course.concepts[cid].scope,
        "prerequisite_ids": [src for src, dst in course.prerequisites if dst == cid],
        "sub_concepts": subs,
        "sub_concept_coverage": {"mastered": sum(sub["evidence_band"] == "mastered" for sub in subs), "total": len(subs)},
    }


def taught_elsewhere(user, course_id, course):
    """{concept_id: {course_id, title}} for foundation concepts taught in another course the student takes.

    A foundation concept is a prerequisite this course assumes; the graph names the course that
    teaches it. That course is only linked when the student is enrolled in it.
    """
    teaching = {
        cid: concept.extra["importedFrom"]
        for cid, concept in course.concepts.items()
        if concept.scope == "foundation" and isinstance(concept.extra.get("importedFrom"), str)
        and concept.extra["importedFrom"] != course_id
    }
    if not teaching:
        return {}
    from apps.learning.dashboard import enrolled_learners

    enrolled = {learner.course_id for learner in enrolled_learners(user)} & set(teaching.values())
    with tenant_context():
        repo = RecordRepository()
        titles = {}
        for other in enrolled:
            record = repo.get_course(other)
            titles[other] = bilingual(record.data.title) if record else {"ar": other, "en": other}
    return {cid: {"course_id": other, "title": titles[other]} for cid, other in teaching.items() if other in titles}


class StructureView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        with tenant_context():
            pages = lecture_pages(course_id)
        nested = hierarchy(list(course.concepts), course.part_of)
        nodes = {cid: structure_node(course, cid, children) for cid, children in nested.items()}
        for cid, title in taught_elsewhere(request.user, course_id, course).items():
            nodes[cid]["taught_in"] = title
        from apps.learning.lectures import academic_order
        lectures = academic_order(course_id, lecture_concepts([course.concepts[cid] for cid in nested], pages))
        placed = {cid for lecture in lectures for cid in lecture["concept_ids"]}
        lecture_objectives = list({
            course.objective_of[cid]
            for parent in placed
            for cid in (parent, *(entry["concept_id"] for entry in nested[parent]))
        })
        recent_practice = InteractionEvent.objects.filter(
            learner=learner, course_id=course_id, event_type="answer_submitted",
            delivery__context="practice", objective_id__in=lecture_objectives,
        ).order_by("-received_at", "-event_id").values_list("objective_id", flat=True).first()
        return Response({
            "release_id": course.release_id,
            "recent_practice_objective_id": recent_practice,
            "lectures": [{"key": lecture["key"], "title": lecture["title"], "session_type": lecture["session_type"], "academic_order": lecture["academic_order"], "concepts": [nodes[cid] for cid in lecture["concept_ids"]]} for lecture in lectures],
            "unassigned": [node for cid, node in nodes.items() if cid not in placed],
        })


class ReadinessView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        data = parse(ReadinessQuery, request.query_params.dict())
        learner = active_learner(request.user, course_id)
        course = load_course(course_id, learner)
        target = course.concept(data["objective_id"])
        prerequisites, advice = assess(course, learner, course_id, target)
        return Response({
            "target": course.state(target),
            "prerequisites": prerequisites,
            "warning_level": highest_level(p["warning_level"] for p in prerequisites),
            "recommended_action": advice["action"],
            "remediation_target": course.state(advice["target"]) if advice["target"] else None,
            "reason_code": advice["reason_code"],
            "reason": REASONS[advice["reason_code"]],
            "can_proceed": True,
        })


def routed_objective(course_id, learner):
    with tenant_context():
        route = path_data(RecordRepository(), course_id, learner)[0]
    objective = (route["next"] or {}).get("objective_id")
    if not objective:
        raise Http404
    return objective


def recommendation_for_course(learner, course_id, objective_id=None):
    """Resolve the same server-owned next activity shown by the learning page."""
    course = load_course(course_id, learner)
    target = course.concept(objective_id or routed_objective(course_id, learner))
    prerequisites, advice = assess(course, learner, course_id, target)
    struggling = is_struggling(course.mastery[target])
    activity = next_activity(advice, struggling, prerequisites)
    chosen = course.state(activity["concept_id"] or target)
    return {
        "objective_id": chosen["objective_id"],
        "concept_id": chosen["concept_id"],
        "label": chosen["label"],
        "activity": ACTIVITY_NAMES.get(activity["activity"], activity["activity"]),
        "reason_code": activity["reason_code"],
        "reason": REASONS[activity["reason_code"]],
        "needs_prerequisite_check": activity["activity"] == "prerequisite_check",
        "remediation_required": activity["activity"] == "remediation",
        "can_proceed": True,
        "original_target": course.state(target),
        "reactive": struggling,
        "release_id": course.release_id,
    }


class NextView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        data = parse(NextQuery, request.query_params.dict())
        learner = active_learner(request.user, course_id)
        result = recommendation_for_course(learner, course_id, data.get("objective_id"))
        return Response({key: value for key, value in result.items() if key != "release_id"})


def write_event(learner, course_id, data, event_type, objective_id, payload):
    return InteractionEvent.objects.create(
        learner=learner, course_id=course_id, session=open_session(learner, course_id), event_type=event_type,
        occurred_at=timezone.now(), client_sequence=data["client_sequence"], objective_id=objective_id, payload=payload,
    )


class PrerequisiteWarningView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(WarningRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        asked = {key: data[key] for key in ("target_objective_id", "prerequisite_objective_id", "decision")}
        event = existing_event(learner, data["client_sequence"], "prerequisite_warning", None, asked)
        if event:
            return Response({"event_id": str(event.pk), "warning_level": event.payload["warning_level"], "duplicate": True})
        course = load_course(course_id, learner)
        target = course.concept(data["target_objective_id"])
        prerequisite = course.concept_of.get(data["prerequisite_objective_id"])
        if prerequisite not in {step["concept_id"] for step in course.walk(target)}:
            raise ValidationError({"prerequisite_objective_id": ["Not a prerequisite of the target within two levels."]})
        state = course.state(prerequisite)
        level = course.warning(prerequisite)
        if level is None:
            raise ValidationError({"prerequisite_objective_id": ["No warning applies to this prerequisite."]})
        payload = {**asked, "warning_level": level, "p_mastery": state["p_mastery"], "n_evidence": state["n_evidence"]}
        event = write_event(learner, course_id, data, "prerequisite_warning", data["target_objective_id"], payload)
        return Response({"event_id": str(event.pk), "warning_level": level, "duplicate": False}, status=201)


def shown_job_locale(request, course_id, job_id, objective_id):
    """Locale of the caller's completed, non-refused tutor answer for this course, else 404."""
    from apps.jobs.models import EngineJob

    job = EngineJob.objects.filter(
        pk=job_id, kind="tutor_answer", requested_by=request.user.ref_user_id, course_id=course_id, status="completed",
    ).first()
    locale = (job.payload or {}).get("locale") if job else None
    if (not job or not isinstance(job.result, dict) or job.result.get("refused")
            or locale not in ("ar", "en", "mixed") or job.payload.get("purpose") != "official"
            or job.payload.get("objective_id") != objective_id):
        raise Http404
    check_tutor_result(request.user, job)
    return locale


class ExplanationView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(ExplanationRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        asked = {key: data[key] for key in ("objective_id", "style", "regenerated")}
        locale = shown_job_locale(request, course_id, data["job_id"], data["objective_id"])
        event = existing_event(learner, data["client_sequence"], "explanation_shown", None, asked)
        if event:
            return Response({"event_id": str(event.pk), "duplicate": True})
        load_course(course_id, learner).concept(data["objective_id"])
        event = write_event(learner, course_id, data, "explanation_shown", data["objective_id"], {**asked, "locale": locale})
        return Response({"event_id": str(event.pk), "duplicate": False}, status=201)


class LectureDocumentView(AccountAPIView):
    """The lecture's own PDF for an enrolled student (the Content panel of the learning page)."""

    permission_classes = [IsCourseStudent]

    def get(self, request, course_id, key):
        active_learner(request.user, course_id)
        with tenant_context():
            upload_id = lecture_upload(course_id, key)
        if upload_id is None:
            raise Http404
        return original_pdf_response(upload_id, request.headers.get("Range"))
