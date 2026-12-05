from django.http import Http404
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView, validated

from . import confidence, services

SEMANTIC_TYPES = ["prerequisite", "related", "optional_bridge", "is_a", "part_of", "used_in", "solves"]
ID = {"max_length": 200}


class Strict(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, dict) and set(data) - set(self.fields):
            raise ValidationError({"detail": ["Unknown fields."]})
        return super().to_internal_value(data)


class BuildCreate(Strict):
    locale = serializers.ChoiceField(choices=["en", "ar"], default="en")
    document_ids = serializers.ListField(child=serializers.CharField(**ID), min_length=1, max_length=300, required=False)
    recheck_lecture_id = serializers.CharField(min_length=1, required=False, **ID)

    def validate(self, attrs):
        if ("document_ids" in attrs) == ("recheck_lecture_id" in attrs):
            raise ValidationError({"detail": ["Give exactly one of document_ids or recheck_lecture_id."]})
        return attrs


class BuildAction(Strict):
    action = serializers.ChoiceField(choices=["cancel", "retry"])


class AcceptedEdge(serializers.Serializer):
    def get_fields(self):  # "from" is a Python keyword, so the fields are declared here
        return {
            "id": serializers.RegexField(r"\A[0-9a-f]{16}\Z", required=False),
            "from": serializers.CharField(max_length=120, required=False),
            "to": serializers.CharField(max_length=120, required=False),
            "type": serializers.ChoiceField(choices=SEMANTIC_TYPES, required=False),
        }

    def validate(self, attrs):
        endpoints = ("from" in attrs, "to" in attrs)
        if any(endpoints) and not all(endpoints):
            raise ValidationError({"detail": ["Give both from and to."]})
        if "id" not in attrs and not all(endpoints):
            raise ValidationError({"detail": ["Give an edge id or both from and to."]})
        return attrs


class EdgeReview(Strict):
    proposal_id = serializers.CharField(max_length=120)
    accept = serializers.ListField(child=AcceptedEdge(), max_length=400)
    resolutions = serializers.DictField(child=serializers.CharField(max_length=120), required=False, default=dict)
    reject_concepts = serializers.ListField(child=serializers.CharField(max_length=120), max_length=200,
                                            required=False, default=list)


def check_path(*values):
    if any("\x00" in v or len(v) > 160 for v in values):
        raise Http404


def idempotency_key(request):
    key = request.headers.get("Idempotency-Key")
    if key is not None and (not 8 <= len(key) <= 100 or "\x00" in key):
        raise ValidationError({"Idempotency-Key": ["Invalid idempotency key."]})
    return key


class BuildsView(AccountAPIView):
    def get(self, request, courseId):
        check_path(courseId)
        return Response(services.build_history(request.user, courseId))

    def post(self, request, courseId):
        check_path(courseId)
        job, created = services.request_build(request.user, courseId, validated(BuildCreate, request),
                                              idempotency_key(request))
        return Response(job, status=202 if created else 200)


class BuildView(AccountAPIView):
    def post(self, request, courseId, jobId):
        check_path(courseId, jobId)
        return Response(services.build_action(request.user, courseId, jobId,
                                              validated(BuildAction, request)["action"]))


class ProposalView(AccountAPIView):
    def get(self, request, courseId):
        check_path(courseId)
        return Response(services.latest_proposal(request.user, courseId))


class EdgeReviewView(AccountAPIView):
    def post(self, request, courseId):
        check_path(courseId)
        return Response(services.review_edges(request.user, courseId, validated(EdgeReview, request)))


class PublishView(AccountAPIView):
    def post(self, request, courseId):
        check_path(courseId)
        return Response(services.publish(request.user, courseId), status=201)


class ConfidenceThreshold(Strict):
    threshold = serializers.IntegerField(min_value=0, max_value=100)


class ConfidenceDecision(Strict):
    concept_id = serializers.CharField(max_length=120)
    decision = serializers.ChoiceField(choices=["approve", "reject"])
    justification = serializers.CharField(max_length=500, required=False, allow_blank=True)


class ConfidenceView(AccountAPIView):
    def get(self, request, courseId):
        check_path(courseId)
        return Response(confidence.confidence_overview(request.user, courseId))

    def patch(self, request, courseId):
        check_path(courseId)
        data = validated(ConfidenceThreshold, request)
        return Response(confidence.save_threshold(request.user, courseId, data["threshold"]))


class ConfidenceDecisionView(AccountAPIView):
    def post(self, request, courseId, proposalId):
        check_path(courseId, proposalId)
        data = validated(ConfidenceDecision, request)
        return Response(confidence.decide(request.user, courseId, proposalId, **data))
