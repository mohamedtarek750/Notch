"""Validation and compatibility projection for the seven approved student answers."""

from rest_framework import serializers

ANSWER_CHOICES = {
    "learning_language": {"english", "arabic_technical", "mixed"},
    "practice_language": {"english", "arabic_technical", "choose_during_practice"},
    "presentations": {"step_by_step", "worked_examples", "visual_explanations", "interactive_activities", "short_summaries", "automatic"},
    "explanation_detail": {"short", "balanced", "detailed", "depends"},
    "learning_goals": {"deep_understanding", "academic_performance", "exam_preparation", "foundations", "practical_application"},
    "session_duration": {"under_15", "15_30", "30_60", "over_60", "varies"},
    "study_organization": {"regularly", "after_lectures", "before_exams", "free_time", "no_fixed_routine"},
}
MULTI_SELECT = {"presentations", "learning_goals"}


def validate_draft(value, *, complete=False):
    if not isinstance(value, dict):
        raise serializers.ValidationError({"draft": ["Expected an object."]})
    errors = {}
    unknown = set(value) - set(ANSWER_CHOICES)
    if unknown:
        errors.update({key: ["Unknown answer field."] for key in sorted(unknown)})
    if complete:
        for key in set(ANSWER_CHOICES) - set(value):
            errors[key] = ["This answer is required."]
    clean = {}
    for key, answer in value.items():
        if key not in ANSWER_CHOICES:
            continue
        choices = ANSWER_CHOICES[key]
        if key in MULTI_SELECT:
            if not isinstance(answer, list) or any(not isinstance(item, str) for item in answer):
                errors[key] = ["Select at least one valid option."]
                continue
            if len(answer) != len(set(answer)) or not set(answer) <= choices:
                errors[key] = ["One or more selected options are invalid."]
                continue
            if key == "presentations" and "automatic" in answer and len(answer) != 1:
                errors[key] = ["Automatic presentation must be selected by itself."]
                continue
            if complete and not answer:
                errors[key] = ["Select at least one valid option."]
                continue
            clean[key] = answer
        elif not isinstance(answer, str) or answer not in choices:
            errors[key] = ["Select a valid option."]
        else:
            clean[key] = answer
    if errors:
        raise serializers.ValidationError(errors)
    return clean


def legacy_preference_projection(draft):
    """Map only directly compatible answers; never overwrite existing legacy values."""
    result = {}
    language = draft.get("learning_language")
    if language:
        result["lesson_language"] = {"english": "en", "arabic_technical": "ar", "mixed": "mixed"}[language]
    presentations = draft.get("presentations", [])
    if "step_by_step" in presentations:
        result["presentation"] = "steps"
    elif "worked_examples" in presentations and "presentation" not in result:
        result["presentation"] = "example"
    return result


def legacy_answer_draft(preference):
    """Expose only unambiguous legacy values as editable questionnaire defaults."""
    if preference is None:
        return {}
    draft = {}
    if preference.lesson_language:
        draft["learning_language"] = {"en": "english", "ar": "arabic_technical", "mixed": "mixed"}[preference.lesson_language]
    if preference.presentation in {"steps", "example"}:
        draft["presentations"] = ["step_by_step" if preference.presentation == "steps" else "worked_examples"]
    elif preference.presentation in {"short", "detailed"}:
        draft["explanation_detail"] = preference.presentation
    return draft
