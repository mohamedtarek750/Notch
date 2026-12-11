import hashlib
import json
import re

from django.db import connection, transaction
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.models import Learner
from apps.accounts.permissions import (
    IsAssignedAdvisor,
    IsCourseInstructor,
    IsCourseStudent,
    require_active_consent,
)
from apps.accounts.services import course_access
from apps.core.middleware import tenant_context
from apps.learning import exam_bank
from apps.learning.domain.attempt import Attempt
from apps.learning.domain.mastery import derive_objective, target_difficulty
from apps.learning.domain.path import learning_path
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    LearningSession,
    MasterySnapshot,
)
from apps.learning.serializers import AttemptRequest, HintRequest, PracticeRequest
from apps.reference.records import RecordRepository
from apps.reference.schemas import GraphReleaseData, to_json


class NotPublished(APIException):
    status_code = 409
    default_code = "not_published"
    default_detail = "A published graph is required."


def bilingual(value):
    return {"ar": value.ar, "en": value.en}


class CanReadGraph:
    def has_permission(self, request, view):
        for permission in (IsCourseStudent, IsCourseInstructor, IsAssignedAdvisor):
            try:
                if permission().has_permission(request, view):
                    return True
            except Http404:
                continue
        raise Http404


def latest_published_release(repo, course_id):
    row = repo._rows("graph_release", course_id).filter(data__publishedAt__isnull=False).exclude(data__publishedAt="").order_by("-created_at", "-id").first()
    return repo._wrap(row, GraphReleaseData) if row else None


def teaches(user, course_id):
    """True for an instructor of the course (students and advisors read the plain graph)."""
    try:
        course_access(user, course_id, "instructor")
    except Http404:
        return False
    return True


def graph_concept(item, instructor):
    """A published concept. Instructors also see where it comes from: `scope` ("course" or
    "foundation") and `imported_from` (the course that teaches it); both are optional."""
    concept = {"id": item.id, "label": bilingual(item.label), "evidence_ids": item.evidenceIds}
    if instructor:
        if item.scope:
            concept["scope"] = item.scope
        if isinstance(item.extra.get("importedFrom"), str):
            concept["imported_from"] = item.extra["importedFrom"]
    return concept


class GraphView(AccountAPIView):
    permission_classes = [CanReadGraph]

    def get(self, request, course_id):
        with tenant_context():
            release = latest_published_release(RecordRepository(), course_id)
        if release is None or not release.data.publishedAt:
            raise NotPublished()
        graph = release.data.graph
        instructor = teaches(request.user, course_id)
        return Response({
            "release_id": release.id,
            "published_at": release.data.publishedAt,
            "concepts": [graph_concept(item, instructor) for item in graph.concepts],
            "edges": [{"from": edge.from_, "to": edge.to, "type": edge.type, "evidence_ids": edge.evidenceIds, "origin": edge.origin} for edge in graph.edges],
        })


class ContentUnavailable(APIException):
    status_code = 503
    default_code = "service_unavailable"
    default_detail = "The delivered item cannot be graded."


class ContentConflict(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "The delivered item has changed."


class NoPracticeQuestions(APIException):
    status_code = 404
    default_code = "no_practice_questions"
    default_detail = "No practice questions are available for this selection."


class PracticeExhausted(APIException):
    status_code = 404
    default_code = "practice_exhausted"
    default_detail = "You have answered all the available questions for this selection."


class NoExamQuestions(APIException):
    status_code = 404
    default_code = "no_exam_questions"
    default_detail = "No Exam Preparation questions are available for this exam."


def item_digest(item):
    encoded = json.dumps(to_json(item.data), sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class SequenceConflict(APIException):
    status_code = 409
    default_code = "sequence_conflict"
    default_detail = "Sequence already used for different content."


def parse(serializer, body):
    instance = serializer(data=body)
    instance.is_valid(raise_exception=True)
    return instance.validated_data


def own_learner(user, course_id):
    return Learner.objects.get(account=user, course_id=course_id, status="active")


def attempts_for(learner, course_id):
    events = (InteractionEvent.objects.filter(learner=learner, course_id=course_id, event_type="answer_submitted")
              .exclude(payload__context="posttest")
              .exclude(delivery__context="mock", delivery__exam_id=exam_bank.EXAM_ID)
              .select_related("delivery").order_by("received_at", "event_id"))
    result = []
    for event in events:
        assisted = event.assisted_at_submission
        if assisted is None:
            # Legacy answers have no frozen flag; only immutable hints received
            # before the answer can have assisted that attempt.
            assisted = InteractionEvent.objects.filter(
                learner=learner, delivery_id=event.delivery_id, event_type="hint_requested",
                received_at__lte=event.received_at,
            ).exists()
        result.append(Attempt(event.is_correct, event.objective_id, event.occurred_at, assisted, event.delivery.family_id or event.delivery.item_id))
    return result


def practice_items(repo, course_id):
    return [
        row for row in repo.list_items(course_id)
        if row.data.approved and not row.data.protected and row.data.bank != "exam"
        and row.data.kind in ("choice", "transfer", "critique")
    ]


def path_data(repo, course_id, learner, *, release=None, items=None):
    release = release or latest_published_release(repo, course_id)
    if not release or not release.data.publishedAt:
        raise NotPublished()
    available = {item.data.objectiveId for item in items} if items is not None else None
    objectives = repo.list_objectives(course_id)
    attempts = attempts_for(learner, course_id)
    states = {}
    for objective in objectives:
        state = derive_objective(attempts, objective.data.objectiveId, timezone.now())
        state["probability"] = state["mastery_probability"]
        if available is not None and objective.data.objectiveId not in available:
            state["status"] = "unassessable"
        states[objective.data.objectiveId] = state
    graph = release.data.graph
    # D28: cross-course mastery and tutor signals are deferred to T-06b/engine.
    result = learning_path([c.id for c in graph.concepts], [(e.from_, e.to) for e in graph.edges if e.type == "prerequisite"], {o.data.conceptId: o.data.objectiveId for o in objectives if o.data.conceptId}, states, {}, {})
    return result, objectives, states


def seen_families(learner, course_id):
    return {family or item for family, item in InteractionEvent.objects.filter(
        learner=learner, course_id=course_id, event_type="answer_submitted",
    ).values_list("delivery__family_id", "delivery__item_id")}


def choice_aliases(item):
    ids = [option.id for option in item.data.options]
    steps = [f"s{i}" for i, _ in enumerate(item.data.steps or [], 1)] if item.data.kind == "critique" else []
    if all(re.fullmatch(r"[a-z][a-z0-9_]{0,15}", choice) for choice in ids):
        return {choice: choice for choice in ids + steps}
    # The bank permits longer and hyphenated ids. Deliver stable aliases supported
    # by existing attempt requests and delivery constraints.
    return {choice: f"option_{index}" for index, choice in enumerate(ids, 1) if choice not in steps} | dict(zip(steps, steps))


def deliver_practice(learner, course_id, repo, objective_id=None, kind=None):
    """Issue the next unseen approved practice item (D22 one family per first attempt) as a Delivery."""
    bank = practice_items(repo, course_id)
    route, _, states = path_data(repo, course_id, learner, items=bank)
    objective = objective_id or (route["next"] or {}).get("objective_id")
    difficulty = target_difficulty(states.get(objective))
    seen = seen_families(learner, course_id)
    eligible = [item for item in bank if (not objective_id or item.data.objectiveId == objective)
                and (not kind or item.data.kind == kind)]
    if not eligible:
        raise NoPracticeQuestions()
    fresh = [item for item in eligible if (item.data.familyId or item.id) not in seen]
    items = [item for item in fresh if not objective or item.data.objectiveId == objective]
    if not items and not objective_id:
        items = fresh
    levels = {"easy": 0, "medium": 1, "hard": 2}
    items.sort(key=lambda item: (abs(levels[item.data.difficulty] - levels[difficulty]), item.id))
    if not items:
        raise PracticeExhausted()
    item = items[0]
    digest = item_digest(item)
    choices = choice_aliases(item)
    if item.data.key not in choices:
        raise ContentUnavailable()
    delivery = Delivery.objects.create(learner=learner, item_id=item.id, item_digest=digest, key_ref=choices[item.data.key], choice_ids=list(choices.values()), family_id=item.data.familyId or item.id, objective_id=item.data.objectiveId, difficulty=item.data.difficulty, context="practice")
    result = exam_item(item, delivery)
    result["hints_available"] = len(item.data.hints)
    return result, delivery


def has_unseen_practice(learner, course_id, repo, objective_id):
    """Whether an approved, not-yet-seen practice family remains for the objective."""
    seen = seen_families(learner, course_id)
    return any(item.data.objectiveId == objective_id and (item.data.familyId or item.id) not in seen
               for item in practice_items(repo, course_id))


class PracticeView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(PracticeRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        with tenant_context():
            result, _ = deliver_practice(learner, course_id, RecordRepository(), data.get("objective_id"), data.get("kind"))
            return Response(result)


def open_session(learner, course_id):
    session = LearningSession.objects.filter(learner=learner, course_id=course_id, ended_at__isnull=True).order_by("started_at", "id").first()
    return session or LearningSession.objects.create(learner=learner, course_id=course_id)


def existing_event(learner, sequence, event_type, delivery_id, payload):
    event = InteractionEvent.objects.filter(learner=learner, client_sequence=sequence).first()
    if not event:
        return None
    if event.event_type != event_type or event.delivery_id != delivery_id or any(event.payload.get(key) != value for key, value in payload.items()):
        raise SequenceConflict()
    return event


def get_delivery(learner, course_id, delivery_id):
    delivery = Delivery.objects.select_for_update().filter(pk=delivery_id, learner=learner, learner__course_id=course_id).first()
    if not delivery:
        raise Http404
    return delivery


def attempted_response(event, delivery, item, *, duplicate):
    result = {"event_id": str(event.pk), "duplicate": duplicate}
    if delivery.context == "mock":
        return result
    result["is_correct"] = event.is_correct
    if delivery.context == "practice":
        snapshot = MasterySnapshot.objects.filter(based_on_event_id=event.pk).first()
        result["correct_option_id"] = delivery.key_ref
        if item and item_digest(item) == delivery.item_digest:
            result["feedback"] = bilingual(item.data.feedback)
        if snapshot:
            result["mastery"] = snapshot.mastery
    return result


class AttemptView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(AttemptRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        payload = {"context": data["context"], "unknown": data["unknown"]}
        if "selected_option_id" in data:
            payload["selected_option_id"] = data["selected_option_id"]
        event = existing_event(learner, data["client_sequence"], "answer_submitted", data["delivery_id"], payload)
        if event:
            with tenant_context():
                item = RecordRepository().get_item(course_id, event.item_id) if data["context"] == "practice" else None
            return Response(attempted_response(event, event.delivery, item, duplicate=True))
        delivery = get_delivery(learner, course_id, data["delivery_id"])
        if delivery.context != data["context"]:
            raise Http404
        if delivery.context == "mock" and exam_result_query(learner, course_id, "mock", delivery.exam_id).filter(run_id=delivery.run_id).exists():
            raise ContentConflict()
        if not delivery.key_ref or not delivery.item_digest or delivery.choice_ids is None:
            raise ContentUnavailable()
        if InteractionEvent.objects.filter(delivery=delivery, event_type="answer_submitted").exists():
            raise ContentConflict()
        with tenant_context():
            item = RecordRepository().get_item(course_id, delivery.item_id)
        if not item:
            raise Http404
        if not data["unknown"] and data["selected_option_id"] not in delivery.choice_ids:
            raise ValidationError({"selected_option_id": ["Unknown option."]}, code="invalid")
        payload.update({"answer_format": item.data.kind, "delivery_id": str(delivery.pk), "difficulty": delivery.difficulty})
        now = timezone.now()
        if data["context"] not in {"posttest", "mock"}:
            # D43(1): tracer probability before this answer; posttests are not mastery input (D27).
            payload["p_predicted"] = derive_objective(attempts_for(learner, course_id), delivery.objective_id, now)["bkt_probability"]
        event = InteractionEvent.objects.create(learner=learner, course_id=course_id, session=open_session(learner, course_id), event_type="answer_submitted", occurred_at=now, client_sequence=data["client_sequence"], delivery=delivery, item_id=delivery.item_id, objective_id=delivery.objective_id, assisted_at_submission=delivery.assisted, is_correct=not data["unknown"] and data["selected_option_id"] == delivery.key_ref, payload=payload)
        if data["context"] not in {"posttest", "mock"}:
            state = derive_objective(attempts_for(learner, course_id), delivery.objective_id, now)
            MasterySnapshot.objects.create(learner=learner, course_id=course_id, objective_id=delivery.objective_id, mastery=state["mastery_probability"], model_version=state["tracer_version"], based_on_event_id=event.pk)
        return Response(attempted_response(event, delivery, item, duplicate=False))


class HintView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(HintRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        event = existing_event(learner, data["client_sequence"], "hint_requested", data["delivery_id"], {})
        if event:
            if event.delivery.context == "mock":
                raise Http404
            with tenant_context():
                item = RecordRepository().get_item(course_id, event.item_id)
            level = event.payload["hint_level"]
            if not item or item_digest(item) != event.delivery.item_digest:
                raise ContentConflict()
            if len(item.data.hints) < level:
                raise ContentConflict()
            return Response({"event_id": str(event.pk), "hint": bilingual(item.data.hints[level - 1]), "hint_level": level, "duplicate": True})
        delivery = get_delivery(learner, course_id, data["delivery_id"])
        if delivery.context == "mock":
            raise Http404
        if InteractionEvent.objects.filter(delivery=delivery, event_type="answer_submitted").exists():
            raise ContentConflict()
        with tenant_context():
            item = RecordRepository().get_item(course_id, delivery.item_id)
        if not item or item_digest(item) != delivery.item_digest:
            raise ContentConflict()
        if delivery.hints_used >= len(item.data.hints):
            raise Http404
        level = delivery.hints_used + 1
        Delivery.objects.filter(pk=delivery.pk).update(assisted=True, hints_used=level)
        event = InteractionEvent.objects.create(learner=learner, course_id=course_id, session=open_session(learner, course_id), event_type="hint_requested", occurred_at=timezone.now(), client_sequence=data["client_sequence"], delivery=delivery, item_id=delivery.item_id, objective_id=delivery.objective_id, payload={"delivery_id": str(delivery.pk), "hint_level": level})
        return Response({"event_id": str(event.pk), "hint": bilingual(item.data.hints[level - 1]), "hint_level": level, "duplicate": False})


class PathView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        learner = Learner.objects.filter(account=request.user, course_id=course_id, status="active").first()
        if not learner:
            raise Http404
        with tenant_context():
            repo = RecordRepository()
            release = latest_published_release(repo, course_id)
            if release is None:
                raise NotPublished()
            items = practice_items(repo, course_id)
            route, objectives, states = path_data(repo, course_id, learner, release=release, items=items)
        by_id = {objective.data.objectiveId: objective for objective in objectives}
        available = {item.data.objectiveId for item in items}
        rows = []
        for node in route["nodes"]:
            objective = by_id.get(node["objective_id"])
            if objective:
                state = states[objective.data.objectiveId]
                row = {"objective": {"id": objective.data.objectiveId, "course_id": course_id, "title": bilingual(objective.data.title)}, "practice_available": node["objective_id"] in available}
                row.update(mastery=state["mastery_probability"], assessed=state["status"] not in ("unassessed", "unassessable"))
                rows.append(row)
        rendered = {node["concept_id"] for node in route["nodes"] if node["objective_id"] in by_id}
        unavailable = [{"id": concept.id, "title": bilingual(concept.label)} for concept in release.data.graph.concepts
                       if concept.id not in rendered and not concept.extra.get("importedFrom")]
        result = {"objectives": rows, "unavailable_concepts": unavailable, "has_practice_questions": bool(items)}
        seen = seen_families(learner, course_id)
        fresh_objectives = {row.data.objectiveId for row in items if (row.data.familyId or row.id) not in seen}
        candidates = [node for node in route["nodes"] if node["objective_id"] in fresh_objectives]
        next_node = next((node for node in candidates if node["status"] != "secure"), next(iter(candidates), None))
        if next_node:
            result["next"] = {"next_objective_id": next_node["objective_id"], "reason_code": "continue", "path": [node["objective_id"] for node in route["nodes"] if node["objective_id"]]}
        return Response(result)

class SessionCompleteView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id, session_id):
        learner = Learner.objects.filter(account=request.user, course_id=course_id, status="active").first()
        session = LearningSession.objects.select_for_update().filter(pk=session_id, learner=learner, course_id=course_id).first()
        if not session:
            raise Http404
        if session.ended_at is None:
            session.ended_at = timezone.now()
            session.save(update_fields=["ended_at"])
        return Response({})


class ResearchExportView(AccountAPIView):
    def get(self, request, course_id):
        from django.conf import settings
        from django.core.serializers.json import DjangoJSONEncoder
        from django.http import HttpResponse
        from rest_framework.exceptions import PermissionDenied

        from apps.accounts.services import course_access

        if not request.user.is_staff:
            raise PermissionDenied()
        course_access(request.user, course_id)
        if not getattr(settings, "RESEARCH_EXPORT_ENABLED", False):
            return Response({"error": {"code": "export_disabled", "message": "Research export is disabled."}}, status=409)
        fields = ("event_id", "schema_version", "event_type", "learner_id", "course_id", "session_id", "client_sequence", "occurred_at", "received_at", "item_id", "objective_id", "is_correct", "payload")
        events = InteractionEvent.objects.filter(course_id=course_id).values(*fields).order_by("received_at", "event_id")
        body = "".join(json.dumps(row, cls=DjangoJSONEncoder) + "\n" for row in events.iterator())
        return HttpResponse(body, content_type="application/x-ndjson")


class SurveyView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        from .models import SurveyResponse
        from .serializers import SurveyRequest

        data = parse(SurveyRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        if SurveyResponse.objects.filter(learner=learner, course_id=course_id).exists():
            raise ContentConflict()
        SurveyResponse.objects.create(learner=learner, course_id=course_id, **data["answers"])
        return Response(status=201)


class ExamPlanView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        from .models import ExamPlan

        plan = ExamPlan.objects.filter(learner__account=request.user, learner__status="active", course_id=course_id).first()
        if not plan:
            raise Http404
        return Response({"name": plan.title, "date": plan.date.isoformat(), "concepts": plan.concepts})


    @transaction.atomic
    def put(self, request, course_id):
        from .models import ExamPlan
        from .serializers import ExamPlanRequest

        data = parse(ExamPlanRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        ExamPlan.objects.update_or_create(learner=learner, course_id=course_id, defaults={"title": data["name"], "date": data["date"], "concepts": data["concepts"]})
        return Response({"name": data["name"], "date": data["date"].isoformat(), "concepts": data["concepts"]})


class ExamReadinessView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        learner = own_learner(request.user, course_id)
        with tenant_context():
            repo = RecordRepository()
            selection = exam_bank.exam_selection(repo, course_id, learner, latest_published_release(repo, course_id))
            return Response(exam_bank.readiness(learner, course_id, selection))


def exam_result_model(context):
    from .models import MockResult, PosttestResult

    return MockResult if context == "mock" else PosttestResult


def exam_slug(exam_id):
    if exam_id is not None and not re.fullmatch(r"[a-z0-9-]{1,64}", exam_id):
        raise ValidationError({"exam_id": ["Invalid exam identifier."]})


def exam_result_query(learner, course_id, context, exam_id):
    query = exam_result_model(context).objects.filter(learner=learner, course_id=course_id)
    return query.filter(exam_id=exam_id) if context == "mock" else query


def open_exam_deliveries(learner, course_id, context, exam_id):
    finished = exam_result_query(learner, course_id, context, exam_id).values("run_id")
    return Delivery.objects.filter(learner=learner, learner__course_id=course_id, context=context, exam_id=exam_id, run_id__isnull=False).exclude(run_id__in=finished).order_by("issued_at", "delivery_id")


def exam_item(item, delivery):
    aliases = choice_aliases(item)
    result = {"delivery_id": str(delivery.pk), "item_id": item.id, "objective_id": delivery.objective_id, "kind": item.data.kind, "difficulty": delivery.difficulty, "prompt": bilingual(item.data.stem), "options": [{"id": aliases[option.id], "text": bilingual(option.label)} for option in item.data.options]}
    if item.data.steps:
        result["steps"] = [{"id": f"s{i}", "text": bilingual(step)} for i, step in enumerate(item.data.steps, 1)]
    return result


class ExamStartView(AccountAPIView):
    permission_classes = [IsCourseStudent]
    context = "posttest"

    @transaction.atomic
    def post(self, request, course_id, exam_id=None):
        import uuid

        exam_slug(exam_id)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        Learner.objects.select_for_update(no_key=True).get(pk=learner.pk)
        if self.context == "posttest" and exam_result_query(learner, course_id, self.context, exam_id).exists():
            raise ContentConflict()
        deliveries = list(open_exam_deliveries(learner, course_id, self.context, exam_id).select_for_update())
        with tenant_context():
            repo = RecordRepository()
            if deliveries:
                rows = []
                for delivery in deliveries:
                    item = repo.get_item(course_id, delivery.item_id)
                    if not item or item_digest(item) != delivery.item_digest:
                        raise ContentConflict()
                    rows.append(exam_item(item, delivery))
                if self.context == "mock":
                    submitted = set(InteractionEvent.objects.filter(
                        learner=learner, delivery__in=deliveries, event_type="answer_submitted",
                    ).values_list("delivery_id", flat=True))
                    for row, delivery in zip(rows, deliveries):
                        row["answered"] = delivery.pk in submitted
                return Response(rows)
            if self.context == "mock":
                if exam_id != exam_bank.EXAM_ID:
                    raise Http404
                _, groups, _, weights = exam_bank.exam_selection(repo, course_id, learner, latest_published_release(repo, course_id))
                items = exam_bank.mock_questions(groups, weights)
                if not items:
                    raise NoExamQuestions()
            else:
                items = practice_items(repo, course_id)
                route, _, states = path_data(repo, course_id, learner, items=items)
                next_objective = (route["next"] or {}).get("objective_id")
                levels = {"easy": 0, "medium": 1, "hard": 2}
                items.sort(key=lambda item: (item.data.objectiveId != next_objective, abs(levels[item.data.difficulty] - levels[target_difficulty(states.get(item.data.objectiveId))]), item.id))
                if not items:
                    raise Http404
            run_id = uuid.uuid4()
            rows = []
            for item in items[:20]:
                choices = choice_aliases(item)
                if item.data.key not in choices:
                    raise ContentUnavailable()
                delivery = Delivery.objects.create(learner=learner, item_id=item.id, run_id=run_id, exam_id=exam_id, item_digest=item_digest(item), key_ref=choices[item.data.key], choice_ids=list(choices.values()), family_id=item.data.familyId or item.id, objective_id=item.data.objectiveId, difficulty=item.data.difficulty, context=self.context)
                rows.append(exam_item(item, delivery))
            return Response(rows)


class MockStartView(ExamStartView):
    context = "mock"


def result_response(result, exam_id):
    response = {"readiness": result.readiness, "score": result.score, "by_objective": []}
    if exam_id is not None:
        response["exam_id"] = exam_id
    return response


class ExamFinishView(AccountAPIView):
    permission_classes = [IsCourseStudent]
    context = "posttest"

    @transaction.atomic
    def post(self, request, course_id, exam_id=None):
        from .domain.exam import exam_readiness
        from .models import ExamPlan
        from .serializers import MockFinishRequest

        exam_slug(exam_id)
        data = parse(MockFinishRequest, request.data) if self.context == "mock" else {}
        if self.context == "posttest" and request.data:
            raise ValidationError("No request body is expected.")
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        Learner.objects.select_for_update(no_key=True).get(pk=learner.pk)
        deliveries = list(open_exam_deliveries(learner, course_id, self.context, exam_id).select_for_update())
        if not deliveries:
            result = exam_result_query(learner, course_id, self.context, exam_id).order_by("-completed_at", "-pk").first()
            if not result:
                raise Http404
            return Response(result_response(result, exam_id))
        ids = {delivery.pk for delivery in deliveries}
        if "delivery_ids" in data and not set(data["delivery_ids"]).issubset(ids):
            raise ValidationError({"delivery_ids": ["Deliveries must belong to the open run."]})
        correct = InteractionEvent.objects.filter(learner=learner, delivery_id__in=ids, event_type="answer_submitted", is_correct=True).count()
        score = correct / len(deliveries)
        readiness = score
        plan = ExamPlan.objects.filter(learner=learner, course_id=course_id).first()
        if self.context == "mock":
            with tenant_context():
                repo = RecordRepository()
                selection = exam_bank.exam_selection(repo, course_id, learner, latest_published_release(repo, course_id))
                readiness = exam_bank.readiness(learner, course_id, selection, run_id=deliveries[0].run_id)["readiness"]
        elif plan:
            with tenant_context():
                _, objectives, states = path_data(RecordRepository(), course_id, learner)
            exam = {"id": exam_id or "posttest", "name": plan.title, "date": plan.date.isoformat(), "concepts": plan.concepts}
            state_rows = [{"objective_id": key, "status": value["status"], "probability": value["mastery_probability"]} for key, value in states.items()]
            objective_rows = [{"objective_id": obj.data.objectiveId, "title": bilingual(obj.data.title)} for obj in objectives]
            readiness = exam_readiness([exam], state_rows, objective_rows, timezone.now())[0]["about"] / 100
        values = {"learner": learner, "course_id": course_id, "run_id": deliveries[0].run_id, "n_delivered": len(deliveries), "n_correct": correct, "score": score, "readiness": readiness}
        if self.context == "mock":
            values["exam_id"] = exam_id
        result = exam_result_model(self.context).objects.create(**values)
        return Response(result_response(result, exam_id))


class MockFinishView(ExamFinishView):
    context = "mock"


class ExamProtected(APIException):
    status_code = 423
    default_code = "exam_protected"
    default_detail = "Tutor is unavailable during a protected exam."


class TutorJobConflict(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "The idempotency key is already used for a different request."


class EngineFailure(APIException):
    status_code = 503
    default_code = "provider_unavailable"
    default_detail = "The engine could not complete the request."


class BudgetExceeded(APIException):
    status_code = 429
    default_code = "budget_exceeded"
    default_detail = "The model budget is exhausted."


def tutor_band(probability):
    if probability < 0.40:
        return "needs_support"
    if probability < 0.65:
        return "developing"
    if probability < 0.85:
        return "proficient"
    return "mastered"


def tutor_presentation(preference):
    return preference.presentation if preference and preference.presentation else "short"


def official_target(course_id, objective_id):
    """Bind either public objective representation to a concept in the current release."""
    from apps.knowledge.ids import bank_objective_id

    with tenant_context():
        repo = RecordRepository()
        release = latest_published_release(repo, course_id)
        catalog_id = next((row.data.conceptId for row in repo.list_objectives(course_id)
                           if row.data.objectiveId == objective_id), None)
        if release:
            for concept in release.data.graph.concepts:
                if concept.id == catalog_id or bank_objective_id(concept.id) == objective_id:
                    return release.id, concept
    raise ValidationError({"objective_id": ["Choose a released course concept."]})


def check_tutor_access(user, course_id):
    from apps.reference.models import RefExamSession

    require_active_consent(user, course_id)
    with tenant_context():
        if RefExamSession.objects.filter(user_id=user.ref_user_id, course_id=course_id, protected=True,
                                         status="active", ended_at__isnull=True).exists():
            raise ExamProtected()


def official_tutor_payload(user, course_id, objective_id, question, *, locale="en", style="default", detail="standard"):
    """The existing official tutor boundary, shared by direct asks and teaching sessions."""
    from apps.accounts.models import Preference
    from apps.staff.models import CourseSetting

    check_tutor_access(user, course_id)
    learner = own_learner(user, course_id)
    release_id, concept = official_target(course_id, objective_id)
    latest = {}
    snapshots = MasterySnapshot.objects.filter(learner=learner, course_id=course_id).order_by("-computed_at", "-id")
    for snapshot in snapshots:
        latest.setdefault(snapshot.objective_id, snapshot.mastery)
    preference = Preference.objects.filter(account=user).first()
    setting = CourseSetting.objects.filter(course_id=course_id).first()
    return {
        "question": question, "locale": locale,
        "strictness": setting.tutor_strictness if setting else "hints-then-answer",
        "course_ids": [course_id],
        "mastery_context": [{"objective_id": objective, "band": tutor_band(value)} for objective, value in sorted(latest.items())],
        "preferences": {"presentation": tutor_presentation(preference)},
        "style": style, "objective_id": objective_id,
        "purpose": "official", "release_id": release_id, "concept_id": concept.id,
        "structured": True, "detail": detail,
        # D-LS3: a learner who chose Egyptian Arabic gets explanations in it. Scored items are never rewritten.
        **({"dialect": "egyptian"} if locale == "ar" and preference
           and (preference.onboarding_draft or {}).get("learning_language") == "egyptian_arabic" else {}),
    }


def check_tutor_result(user, job):
    from apps.reference.models import RefEvidenceChunk, RefMaterialVersion

    check_tutor_access(user, job.course_id)
    payload = job.payload or {}
    if not payload:
        raise Http404
    if job.status != "completed":
        return
    citations = set((job.result or {}).get("citations") or [])
    # Phase 4: a structured section may cite only evidence the answer's citations already carry.
    sections = ((job.result or {}).get("answer") or {}).get("sections") or []
    if sections and (payload.get("structured") is not True
                     or not {ref for section in sections for ref in section.get("evidence_ids", [])} <= citations):
        raise ContentConflict("The cited material is no longer available.")
    teaching = ((job.result or {}).get("answer") or {}).get("teaching")
    if teaching is not None:
        if payload.get("teaching") is not True:
            raise ContentConflict("Teaching output is not authorized for this tutor request.")
        if not isinstance(teaching, dict):
            raise ContentConflict("The teaching output is malformed.")
        canvas = teaching.get("canvas")
        if isinstance(canvas, dict):
            primitives = canvas.get("primitives")
            if isinstance(primitives, list):
                refs = []
                for primitive in primitives:
                    if not isinstance(primitive, dict) or not isinstance(primitive.get("evidence_ids"), list):
                        refs = []
                        break
                    refs.extend(primitive["evidence_ids"])
                if refs and (not all(isinstance(ref, str) for ref in refs) or not set(refs) <= citations):
                    raise ContentConflict("The teaching canvas cites material outside the checked answer.")
    if payload.get("purpose") == "official":
        try:
            release_id, concept = official_target(job.course_id, payload.get("objective_id"))
        except ValidationError:
            raise ContentConflict("The course release has changed. Request a new explanation.") from None
        if (release_id != payload.get("release_id") or concept.id != payload.get("concept_id")
                or not citations <= set(concept.evidenceIds)):
            raise ContentConflict("The course release has changed. Request a new explanation.")
    if citations:
        with tenant_context():
            versions = RefMaterialVersion.objects.filter(course_id=job.course_id, current_version=True,
                status="published", rights__sendToModel=True, rights__displayExcerpt=True).values("id")
            eligible = RefEvidenceChunk.objects.filter(course_id=job.course_id, status="approved",
                id__in=citations, version_id__in=versions).values_list("id", flat=True)
            if citations != set(eligible):
                raise ContentConflict("The cited material is no longer available.")


def serialize_job(job, include_result=True):
    from apps.jobs.service import ResultInvalid, job_result

    try:
        result = job_result(job) if include_result and job.status == "completed" else None
    except ResultInvalid:
        raise EngineFailure() from None
    if job.kind == "tutor_answer" and result:
        result = {key: value for key, value in result.items() if key != "tokens"}
    return {"id": str(job.pk), "kind": job.kind, "status": job.status, "result": result, "error_code": job.error_code, "created_at": job.created_at, "completed_at": job.completed_at}


class TutorView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def post(self, request, course_id):
        from apps.accounts.models import Preference
        from apps.jobs.service import (
            JobConflict,
            ResultInvalid,
            enqueue,
            job_result,
            wait_for_job,
        )
        from apps.staff.models import CourseSetting

        from .serializers import TutorRequest

        data = parse(TutorRequest, request.data)
        key = request.headers.get("Idempotency-Key")
        if key is not None and not 8 <= len(key) <= 100:
            raise ValidationError({"Idempotency-Key": ["Must be 8 to 100 characters."]})
        with transaction.atomic():
            check_tutor_access(request.user, course_id)
            learner = own_learner(request.user, course_id)
            binding = {"purpose": data["purpose"]}
            if data["purpose"] == "official":
                release_id, concept = official_target(course_id, data.get("objective_id"))
                binding.update(release_id=release_id, concept_id=concept.id, objective_id=data["objective_id"])
            elif "objective_id" in data:
                raise ValidationError({"objective_id": ["An objective requires official tutor mode."]})
            latest = {}
            snapshots = MasterySnapshot.objects.filter(learner=learner, course_id=course_id).order_by("-computed_at", "-id")
            for snapshot in snapshots:
                latest.setdefault(snapshot.objective_id, snapshot.mastery)
            preference = Preference.objects.filter(account=request.user).first()
            setting = CourseSetting.objects.filter(course_id=course_id).first()
            payload = {"question": data["question"], "locale": data["locale"], "strictness": setting.tutor_strictness if setting else "hints-then-answer", "course_ids": [course_id], "mastery_context": [{"objective_id": objective, "band": tutor_band(value)} for objective, value in sorted(latest.items())], "preferences": {"presentation": tutor_presentation(preference)}, "style": data["style"], "objective_id": data.get("objective_id")}
            payload.update(binding)
            if data["structured"]:
                if data["purpose"] != "official":
                    raise ValidationError({"structured": ["Structured explanations require official tutor mode."]})
                payload.update(structured=True, detail=data["detail"])
            if data["purpose"] == "document":
                payload["mastery_context"] = []
            try:
                job = enqueue("tutor_answer", course_id, request.user.ref_user_id, payload, key)
            except JobConflict:
                raise TutorJobConflict() from None
        if connection.in_atomic_block:
            return Response(serialize_job(job), status=202)
        job = wait_for_job(job.pk, timeout=25)
        if job.status == "completed":
            check_tutor_result(request.user, job)
            try:
                result = job_result(job)
            except ResultInvalid:
                raise EngineFailure() from None
            return Response({key: value for key, value in result.items() if key != "tokens"})
        if job.status in ("failed", "cancelled"):
            if job.error_code == "budget_exceeded":
                raise BudgetExceeded()
            raise EngineFailure()
        return Response(serialize_job(job), status=202)


class JobPollView(AccountAPIView):
    def get(self, request, job_id):
        from apps.jobs.models import EngineJob

        job = EngineJob.objects.filter(pk=job_id).first()
        if not job:
            raise Http404
        if job.requested_by != request.user.ref_user_id:
            if job.kind == "tutor_answer":
                raise Http404
            self.kwargs["course_id"] = job.course_id
            if not IsCourseInstructor().has_permission(request, self):
                raise Http404
        if job.kind == "tutor_answer":
            check_tutor_result(request.user, job)
        return Response(serialize_job(job))


