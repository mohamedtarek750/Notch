from rest_framework import serializers

from apps.accounts.errors import ForbiddenField
from apps.accounts.serializers import StrictSerializer


class LearningRequest(StrictSerializer):
    def to_internal_value(self, data):
        stack = [data]
        while stack:
            value = stack.pop()
            if isinstance(value, dict):
                if any(key.replace("_", "").casefold() == "explanation" for key in value):
                    raise ForbiddenField({"explanation": ["Forbidden field."]}, code="forbidden")
                stack.extend(value.values())
            elif isinstance(value, list):
                stack.extend(value)
        return super().to_internal_value(data)


class PracticeRequest(LearningRequest):
    objective_id = serializers.CharField(max_length=160, required=False)
    kind = serializers.ChoiceField(choices=["choice", "transfer", "critique"], required=False)


class HintRequest(LearningRequest):
    delivery_id = serializers.UUIDField()
    client_sequence = serializers.IntegerField(min_value=0)


class AttemptRequest(HintRequest):
    selected_option_id = serializers.RegexField(r"^[a-z][a-z0-9_]{0,15}$", required=False)
    unknown = serializers.BooleanField(required=False, default=False)
    context = serializers.ChoiceField(choices=["practice", "diagnostic", "mock", "review", "lecture_check", "posttest"], required=False, default="practice")

    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = set(data) - set(self.fields)
            if unknown:
                raise ForbiddenField({key: ["Forbidden field."] for key in sorted(unknown)}, code="forbidden")
        return super().to_internal_value(data)

    def validate(self, data):
        if bool(data.get("selected_option_id")) == data["unknown"]:
            raise serializers.ValidationError("Choose an option or mark unknown.")
        return data


class LikertAnswers(LearningRequest):
    usefulness = serializers.IntegerField(min_value=1, max_value=5)
    trust = serializers.IntegerField(min_value=1, max_value=5)
    language = serializers.IntegerField(min_value=1, max_value=5)
    ease = serializers.IntegerField(min_value=1, max_value=5)
    hints = serializers.IntegerField(min_value=1, max_value=5)
    map = serializers.IntegerField(min_value=1, max_value=5)
    pace = serializers.IntegerField(min_value=1, max_value=5)
    recommend = serializers.IntegerField(min_value=1, max_value=5)


class SurveyRequest(LearningRequest):
    answers = LikertAnswers()


class ExamConcept(LearningRequest):
    concept_id = serializers.CharField(max_length=160)
    weight = serializers.IntegerField(min_value=1, max_value=5)


class ExamPlanRequest(LearningRequest):
    identity_fields = ("name",)
    name = serializers.CharField(min_length=1, max_length=120)
    date = serializers.DateField()
    concepts = ExamConcept(many=True, min_length=1, max_length=200)


class MockFinishRequest(LearningRequest):
    delivery_ids = serializers.ListField(child=serializers.UUIDField(), required=False, min_length=1, max_length=20)


class TutorRequest(LearningRequest):
    purpose = serializers.ChoiceField(choices=["document", "official"], required=False, default="document")
    question = serializers.CharField(min_length=1, max_length=2000)
    locale = serializers.ChoiceField(choices=["ar", "en", "mixed"], required=False, default="en")
    style = serializers.ChoiceField(choices=["default", "analogy", "step_by_step", "worked_example", "real_world", "summary"], required=False, default="default")
    objective_id = serializers.CharField(max_length=160, required=False)
    # Phase 4: an official objective explanation may ask for structured, cited sections and a level of detail.
    detail = serializers.ChoiceField(choices=["brief", "standard", "detailed"], required=False, default="standard")
    structured = serializers.BooleanField(required=False, default=False)
