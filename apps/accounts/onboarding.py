"""Validation and compatibility projection for the student questionnaire answers.

Every question is optional (D-LS2): a missing answer means NOTCH decides automatically. `skipped`
lists the questions the student passed over, so a resumed questionnaire knows what was already seen.
Egyptian Arabic is an explanation language only (D-LS3); scored questions keep their approved language.
"""

from rest_framework import serializers

ANSWER_CHOICES = {
    "interface_language": {"english", "arabic"},
    "learning_language": {"english", "arabic_technical", "egyptian_arabic", "mixed"},
    "practice_language": {"english", "arabic_technical", "choose_during_practice"},
    "presentations": {"step_by_step", "worked_examples", "visual_explanations", "interactive_activities", "short_summaries", "automatic"},
    "explanation_detail": {"short", "balanced", "detailed", "depends"},
    "learning_goals": {"deep_understanding", "academic_performance", "exam_preparation", "foundations", "practical_application"},
    "session_duration": {"under_15", "15_30", "30_60", "over_60", "varies"},
    "study_organization": {"regularly", "after_lectures", "before_exams", "free_time", "no_fixed_routine"},
    "activities": {"practice_questions", "interactive_labs", "tutor_conversation", "visual_canvas", "review_summaries", "automatic"},
    "guidance": {"recommended", "balanced", "independent"},
}
MULTI_SELECT = {"presentations", "learning_goals", "activities"}
SKIPPED = "skipped"


def merge_draft(saved, patch):
    """Apply a validated patch: answering a question un-skips it, skipping a question clears its answer."""
    merged = {key: value for key, value in saved.items() if key != SKIPPED}
    skipped = [key for key in saved.get(SKIPPED, []) if key not in patch]
    for key in patch.get(SKIPPED, []):
        merged.pop(key, None)
        if key not in skipped:
            skipped.append(key)
    merged.update({key: value for key, value in patch.items() if key != SKIPPED})
    if skipped:
        merged[SKIPPED] = skipped
    return merged


def validate_draft(value, *, complete=False):
    if not isinstance(value, dict):
        raise serializers.ValidationError({"draft": ["Expected an object."]})
    errors = {}
    unknown = set(value) - set(ANSWER_CHOICES) - {SKIPPED}
    if unknown:
        errors.update({key: ["Unknown answer field."] for key in sorted(unknown)})
    clean = {}
    if SKIPPED in value:
        skipped = value[SKIPPED]
        if (
            not isinstance(skipped, list)
            or any(not isinstance(key, str) or key not in ANSWER_CHOICES for key in skipped)
            or len(skipped) != len(set(skipped))
        ):
            errors[SKIPPED] = ["List each skipped question once."]
        elif set(skipped) & set(value):
            errors[SKIPPED] = ["A question cannot be answered and skipped."]
        elif skipped:
            clean[SKIPPED] = skipped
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
            if "automatic" in answer and len(answer) != 1:
                errors[key] = ["Automatic must be selected by itself."]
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
        # Egyptian Arabic lessons start from Arabic; the dialect itself is an explanation preference.
        result["lesson_language"] = {"english": "en", "arabic_technical": "ar", "egyptian_arabic": "ar", "mixed": "mixed"}[language]
    interface = draft.get("interface_language")
    if interface:
        result["ui_language"] = {"english": "en", "arabic": "ar"}[interface]
    presentations = draft.get("presentations", [])
    if "step_by_step" in presentations:
        result["presentation"] = "steps"
    elif "worked_examples" in presentations and "presentation" not in result:
        result["presentation"] = "example"
    return result


LEGACY_FIELDS = {"learning_language": "lesson_language", "interface_language": "ui_language", "presentations": "presentation"}


def legacy_cleared_fields(skipped):
    """Legacy preference fields that follow an answer the student reset to automatic."""
    return [LEGACY_FIELDS[key] for key in skipped if key in LEGACY_FIELDS]


def legacy_answer_draft(preference):
    """Expose only unambiguous legacy values as editable questionnaire defaults."""
    if preference is None:
        return {}
    draft = {}
    if preference.ui_language:
        draft["interface_language"] = {"en": "english", "ar": "arabic"}[preference.ui_language]
    if preference.lesson_language:
        draft["learning_language"] = {"en": "english", "ar": "arabic_technical", "mixed": "mixed"}[preference.lesson_language]
    if preference.presentation in {"steps", "example"}:
        draft["presentations"] = ["step_by_step" if preference.presentation == "steps" else "worked_examples"]
    elif preference.presentation in {"short", "detailed"}:
        draft["explanation_detail"] = preference.presentation
    return draft
