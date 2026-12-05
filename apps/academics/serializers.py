"""Strict request bodies for activities. Field names avoid the D9 deny list (no `name`, `duration`, `answer`)."""

from rest_framework import serializers

from apps.accounts.serializers import StrictSerializer
from apps.courses.serializers import PageQuery

from .models import (
    ANSWER_RELEASE,
    ASSISTANCE_MODES,
    ASSISTANCE_SCOPES,
    DELIVERIES,
    EXAM_TYPES,
    KINDS,
    NAVIGATION,
)

TITLE_MAX = 200
INSTRUCTIONS_MAX = 8000
MAX_RESOURCES = 20


class TitleRequest(StrictSerializer):
    ar = serializers.CharField(min_length=1, max_length=TITLE_MAX)
    en = serializers.CharField(min_length=1, max_length=TITLE_MAX)


class InstructionsRequest(StrictSerializer):
    ar = serializers.CharField(max_length=INSTRUCTIONS_MAX, allow_blank=True)
    en = serializers.CharField(max_length=INSTRUCTIONS_MAX, allow_blank=True)


class ResourceRequest(StrictSerializer):
    """An approved resource: a course material by `source_key`, or an HTTPS link with a title."""

    type = serializers.ChoiceField(choices=["material", "link"])
    source_key = serializers.CharField(max_length=200, required=False)
    url = serializers.URLField(max_length=2000, required=False)
    title = TitleRequest(required=False)

    def validate(self, data):
        if data["type"] == "material":
            if "source_key" not in data or {"url", "title"} & data.keys():
                raise serializers.ValidationError("A material resource has only a source_key.")
            return {"type": "material", "source_key": data["source_key"]}
        if "url" not in data or "title" not in data or "source_key" in data:
            raise serializers.ValidationError("A link resource needs a url and a title.")
        if not data["url"].lower().startswith("https://"):
            raise serializers.ValidationError({"url": ["Links must use HTTPS."]})
        return {"type": "link", "url": data["url"], "title": dict(data["title"])}


class ActivityFields(StrictSerializer):
    exam_type = serializers.ChoiceField(choices=EXAM_TYPES, allow_null=True, required=False)
    title = TitleRequest(required=False)
    instructions = InstructionsRequest(required=False)
    opens_at = serializers.DateTimeField(allow_null=True, required=False)
    due_at = serializers.DateTimeField(allow_null=True, required=False)
    closes_at = serializers.DateTimeField(allow_null=True, required=False)
    time_limit_minutes = serializers.IntegerField(min_value=1, max_value=600, allow_null=True, required=False)
    attempt_limit = serializers.IntegerField(min_value=1, max_value=20, allow_null=True, required=False)
    navigation = serializers.ChoiceField(choices=NAVIGATION, allow_null=True, required=False)
    allow_resubmission = serializers.BooleanField(required=False)
    assistance_mode = serializers.ChoiceField(choices=ASSISTANCE_MODES, required=False)
    assistance_scope = serializers.ChoiceField(choices=ASSISTANCE_SCOPES, required=False)
    approved_resources = ResourceRequest(many=True, required=False, max_length=MAX_RESOURCES)
    answer_release = serializers.ChoiceField(choices=ANSWER_RELEASE, required=False)
    session_key = serializers.CharField(max_length=200, allow_null=True, required=False)


class ActivityCreateRequest(ActivityFields):
    kind = serializers.ChoiceField(choices=KINDS)
    delivery = serializers.ChoiceField(choices=DELIVERIES)
    title = TitleRequest()


class ActivityUpdateRequest(ActivityFields):
    """Partial edit. `kind` and `delivery` change only while the activity is a draft."""

    kind = serializers.ChoiceField(choices=KINDS, required=False)
    delivery = serializers.ChoiceField(choices=DELIVERIES, required=False)
    policy_confirmed = serializers.BooleanField(required=False, default=False)


class PublishRequest(StrictSerializer):
    policy_confirmed = serializers.BooleanField()


class ActivityListQuery(PageQuery):
    kind = serializers.ChoiceField(choices=KINDS, required=False)
    status = serializers.ChoiceField(choices=["draft", "published", "archived"], required=False)
    group = serializers.ChoiceField(choices=["assignments", "assessments"], required=False)


class PlannerQuery(StrictSerializer):
    # `from` is a Python keyword, so the field is renamed in to_internal_value.
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    course_id = serializers.CharField(max_length=160, required=False)
    view = serializers.ChoiceField(choices=["all", "attention"], default="all")
    limit = serializers.IntegerField(min_value=1, max_value=200, default=200)

    def to_internal_value(self, data):
        data = {("start" if key == "from" else "end" if key == "to" else key): value for key, value in data.items()}
        return super().to_internal_value(data)
