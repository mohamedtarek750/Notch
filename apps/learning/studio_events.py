"""Learning Studio analytics events (Phase 8, B9): `teaching_checkpoint`, `lab_interaction`, `preference_changed`.

Each event carries only ids and fixed choices: no text, no answer, no duration, no time spent. They are written to
`nb_interaction_event` like every other learning event (consent required, idempotent on `client_sequence`,
covered by erasure and export) and only while `settings.STUDIO_EVENTS` is on. It is off by default until the
privacy review of B9 approves the three types; while it is off the request is still checked and nothing is kept.
"""

from django.conf import settings
from django.db import transaction
from django.http import Http404
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.permissions import IsCourseStudent, require_active_consent
from apps.accounts.personalization import SIGNALS
from apps.learning.api import existing_event, own_learner, parse
from apps.learning.learning_page import ClosedRequest, write_event
from apps.learning.models import TeachingSession
from apps.learning.teaching import session_labs
from apps.reference.schemas import LAB_IDS

STUDIO_EVENT_TYPES = ("teaching_checkpoint", "lab_interaction", "preference_changed")
# opened: the learner opened the lab; used: first change of a control or frame; asked: asked the teacher about it.
LAB_ACTIONS = ("opened", "used", "asked")
PREFERENCES = ("style", "detail", "language")
# The lesson's Personalize menu can also return to the default style.
PREFERENCE_VALUES = {key: (*SIGNALS[key], "default") if key == "style" else SIGNALS[key] for key in PREFERENCES}
# The payload keys of each type (the database CHECK in migration 0024 holds the same list).
PAYLOAD_KEYS = {
    "teaching_checkpoint": ("teaching_session_id", "delivery_id"),
    "lab_interaction": ("teaching_session_id", "lab_id", "action"),
    "preference_changed": ("preference", "value"),
}


class StudioEventRequest(ClosedRequest):
    event_type = serializers.ChoiceField(choices=STUDIO_EVENT_TYPES)
    client_sequence = serializers.IntegerField(min_value=0)
    teaching_session_id = serializers.UUIDField(required=False)
    delivery_id = serializers.UUIDField(required=False)
    lab_id = serializers.ChoiceField(choices=LAB_IDS, required=False)
    action = serializers.ChoiceField(choices=LAB_ACTIONS, required=False)
    preference = serializers.ChoiceField(choices=PREFERENCES, required=False)
    value = serializers.CharField(max_length=24, required=False)

    def validate(self, attrs):
        wanted = set(PAYLOAD_KEYS[attrs["event_type"]])
        given = set(attrs) - {"event_type", "client_sequence"}
        if given != wanted:
            raise ValidationError({"detail": f"{attrs['event_type']} takes exactly: {', '.join(sorted(wanted))}."})
        if attrs["event_type"] == "preference_changed" and attrs["value"] not in PREFERENCE_VALUES[attrs["preference"]]:
            raise ValidationError({"value": ["Not a value of this preference."]})
        return attrs


def own_session(learner, course_id, session_id):
    session = TeachingSession.objects.filter(pk=session_id, learner=learner, course_id=course_id).first()
    if not session:
        raise Http404
    return session


def checked_payload(learner, course_id, data):
    """The payload to keep and its objective, after checking every id belongs to this learner's lesson."""
    kind = data["event_type"]
    if kind == "preference_changed":
        return {"preference": data["preference"], "value": data["value"]}, None
    session = own_session(learner, course_id, data["teaching_session_id"])
    if kind == "teaching_checkpoint":
        if (session.checkpoint or {}).get("delivery_id") != str(data["delivery_id"]):
            raise Http404
        return {"teaching_session_id": str(session.pk), "delivery_id": str(data["delivery_id"])}, session.objective_id
    if data["lab_id"] not in session_labs(session):
        raise Http404
    return {"teaching_session_id": str(session.pk), "lab_id": data["lab_id"], "action": data["action"]}, session.objective_id


class StudioEventView(AccountAPIView):
    permission_classes = [IsCourseStudent]

    @transaction.atomic
    def post(self, request, course_id):
        data = parse(StudioEventRequest, request.data)
        require_active_consent(request.user, course_id)
        learner = own_learner(request.user, course_id)
        payload, objective_id = checked_payload(learner, course_id, data)
        if not settings.STUDIO_EVENTS:
            return Response({"recorded": False})
        event = existing_event(learner, data["client_sequence"], data["event_type"], None, payload)
        if event:
            return Response({"recorded": True, "event_id": str(event.pk), "duplicate": True})
        event = write_event(learner, course_id, data, data["event_type"], objective_id, payload)
        return Response({"recorded": True, "event_id": str(event.pk), "duplicate": False}, status=201)
