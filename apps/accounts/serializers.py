from rest_framework import serializers

from .errors import ForbiddenField
from .parsers import MAX_JSON_DEPTH

D9_KEYS = {
    "answer", "answertext", "explanationtext", "elapsedms", "elapsedtime", "duration", "durationms",
    "email", "universityemail", "name", "displayname", "displaynamear", "displaynameen",
    "firstname", "lastname", "password", "learnerid", "userid", "studentid",
}


def forbidden_keys(value, allowed=(), prefix=""):
    found = {}
    stack = [(value, prefix, 1, allowed)]
    while stack:
        node, path, depth, allowed_keys = stack.pop()
        if not isinstance(node, (dict, list)):
            continue
        if depth > MAX_JSON_DEPTH:
            raise serializers.ValidationError({"non_field_errors": ["JSON nesting exceeds depth 32."]}, code="max_depth")
        entries = node.items() if isinstance(node, dict) else enumerate(node)
        for key, child in entries:
            child_path = f"{path}.{key}" if path else str(key)
            if isinstance(node, dict) and key.replace("_", "").casefold() in D9_KEYS and key not in allowed_keys:
                found[child_path] = ["Forbidden field."]
            if isinstance(child, (dict, list)):
                stack.append((child, child_path, depth + 1, ()))
    return found


class StrictSerializer(serializers.Serializer):
    identity_fields = ()

    def to_internal_value(self, data):
        banned = forbidden_keys(data, allowed=self.identity_fields)
        if banned:
            raise ForbiddenField(banned, code="forbidden")
        if isinstance(data, dict):
            unknown = set(data) - set(self.fields)
            if unknown:
                raise serializers.ValidationError({key: ["Unknown field."] for key in sorted(unknown)}, code="unknown")
        return super().to_internal_value(data)


class LoginRequest(StrictSerializer):
    identity_fields = ("email", "password")
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(trim_whitespace=False, write_only=True, max_length=1024)


class PreferencesRequest(StrictSerializer):
    lesson_language = serializers.ChoiceField(choices=["ar", "en", "mixed"], required=False)
    presentation = serializers.ChoiceField(choices=["short", "detailed", "steps", "example"], required=False)
    ui_language = serializers.ChoiceField(choices=["ar", "en"], required=False)


class OnboardingDraftRequest(StrictSerializer):
    draft = serializers.JSONField()


class PersonalizationRequest(StrictSerializer):
    automatic = serializers.BooleanField(required=False)
    locks = serializers.ListField(child=serializers.ChoiceField(choices=["style", "detail", "language"]),
                                  max_length=3, required=False)

    def validate(self, data):
        if not data:
            raise serializers.ValidationError("Send automatic, locks or both.")
        return data


class PreferenceChoiceRequest(StrictSerializer):
    signal = serializers.ChoiceField(choices=["style", "detail", "language", "activity"])
    value = serializers.CharField(max_length=24)

    def validate(self, data):
        from .personalization import SIGNALS
        if data["value"] not in SIGNALS[data["signal"]]:
            raise serializers.ValidationError({"value": ["Not a choice for this signal."]})
        return data


class EmptyRequest(StrictSerializer):
    pass


class OnboardingCompleteRequest(StrictSerializer):
    pass


class ConsentRequest(StrictSerializer):
    course_id = serializers.CharField(max_length=160)
    action = serializers.ChoiceField(choices=["accept", "withdraw"])
    form_version = serializers.CharField(max_length=160)


class EraseRequest(StrictSerializer):
    confirm = serializers.JSONField()

    def validate_confirm(self, value):
        if value is not True:
            raise serializers.ValidationError("Must be true.", code="invalid")
        return value
