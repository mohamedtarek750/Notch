import os

from rest_framework import serializers

from apps.accounts.serializers import StrictSerializer
from apps.courses.serializers import BilingualRequest, PageQuery
from apps.learning.lectures import SESSION_TYPES


class CourseSettingsRequest(StrictSerializer):
    tutor_strictness = serializers.ChoiceField(
        choices=["hints-only", "hints-then-answer", "answer-allowed"]
    )


class AnnouncementRequest(StrictSerializer):
    title = BilingualRequest()
    body = BilingualRequest()


class InterventionRequest(AnnouncementRequest):
    objective_id = serializers.CharField(max_length=160)


class OverrideRequest(StrictSerializer):
    identity_fields = ("student_id",)
    student_id = serializers.CharField(max_length=160)
    objective_id = serializers.CharField(max_length=160)
    status = serializers.ChoiceField(choices=["developing", "secure", "unassessed"])
    reason = serializers.CharField(min_length=8, max_length=2000)


class AdvisorNoteRequest(StrictSerializer):
    course_id = serializers.CharField(max_length=160)
    body = serializers.CharField(min_length=1, max_length=4000)


class PageReviewRequest(StrictSerializer):
    status = serializers.ChoiceField(choices=["approved", "quarantined", "rejected"])
    note = serializers.CharField(
        max_length=1000, required=False, allow_blank=True, default=None
    )


class BankDraftRequest(StrictSerializer):
    skip = serializers.ListField(
        child=serializers.CharField(max_length=200), max_length=600, default=list
    )
    objective_ids = serializers.ListField(
        child=serializers.CharField(max_length=200),
        min_length=1,
        max_length=3,
    )
    confirmed_calls = serializers.IntegerField(min_value=1, max_value=3)

    def validate(self, attrs):
        if len(set(attrs["objective_ids"])) != attrs["confirmed_calls"]:
            raise serializers.ValidationError("Confirm the planned number of generation calls.")
        return attrs


def bank_weight():
    return serializers.IntegerField(min_value=0, max_value=10)


class DraftKindMix(StrictSerializer):
    choice = bank_weight()
    critique = bank_weight()
    transfer = bank_weight()


class DraftDifficultyMix(StrictSerializer):
    easy = bank_weight()
    medium = bank_weight()
    hard = bank_weight()


class BankRunRequest(StrictSerializer):
    id = serializers.UUIDField()
    bank = serializers.ChoiceField(choices=["practice", "exam"], default="practice")
    objective_ids = serializers.ListField(
        child=serializers.CharField(max_length=200), min_length=1, max_length=600
    )
    kinds = DraftKindMix()
    difficulty = DraftDifficultyMix()
    per_concept = serializers.IntegerField(min_value=1, max_value=5)
    confirmed_calls = serializers.IntegerField(min_value=1, max_value=600)

    def validate(self, attrs):
        if not all(any(attrs[key].values()) for key in ("kinds", "difficulty")):
            raise serializers.ValidationError("Choose a positive weight for each mix.")
        if len(set(attrs["objective_ids"])) != attrs["confirmed_calls"]:
            raise serializers.ValidationError("Confirm the planned number of generation calls.")
        return attrs


class BankRunAction(StrictSerializer):
    id = serializers.UUIDField()
    request_id = serializers.UUIDField()
    action = serializers.ChoiceField(choices=["retry", "resume"])
    confirmed_calls = serializers.IntegerField(min_value=1, max_value=600)


class ExamStyleRequest(StrictSerializer):
    style_notes = serializers.CharField(max_length=2000, allow_blank=True)
    exemplars = serializers.ListField(
        child=serializers.CharField(min_length=10, max_length=1500), max_length=5
    )


class LabApprovalRequest(StrictSerializer):
    concept_id = serializers.CharField(max_length=160)
    lab_id = serializers.ChoiceField(choices=("function-derivative", "activation-gradient"))


class LabSettingsRequest(StrictSerializer):
    approvals = serializers.ListField(child=LabApprovalRequest(), max_length=400)


class BankReviewRequest(StrictSerializer):
    ids = serializers.ListField(
        child=serializers.CharField(max_length=200), max_length=600
    )
    decision = serializers.ChoiceField(choices=["approve", "reject"])


class BankDraftQuery(PageQuery):
    status = serializers.ChoiceField(
        choices=["draft", "approved", "rejected"],
        required=False,
    )


class MaterialUploadRequest(StrictSerializer):
    file = serializers.FileField(allow_empty_file=True)
    kind = serializers.ChoiceField(choices=["lecture", "umbrella"])
    title = serializers.CharField(max_length=200, allow_blank=True)
    rights_confirmed = serializers.BooleanField(required=False)
    rights_reference = serializers.CharField(required=False, allow_blank=True, max_length=1000)
    revision_of = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, default=None
    )
    source_key = serializers.RegexField(
        regex=r"\AUMBRELLA-[0-9A-F]{12}\Z", required=False, default=None
    )
    locale = serializers.ChoiceField(choices=["en", "ar"], default="en")
    lecture_number = serializers.IntegerField(
        required=False, min_value=1, max_value=200
    )
    # Lecture files only: lecture, tutorial or lab. Omitted: a revision keeps its original's type,
    # a new file is a lecture.
    session_type = serializers.ChoiceField(choices=SESSION_TYPES, required=False)

    def validate(self, data):
        if os.environ.get("NOTCH_REQUIRE_MATERIAL_REVIEW") != "1" and (
            "rights_confirmed" in self.initial_data or "rights_reference" in self.initial_data
        ):
            raise serializers.ValidationError("Rights fields require controlled material review mode.")
        if data["kind"] == "umbrella" and data.get("lecture_number") is not None:
            raise serializers.ValidationError(
                {"lecture_number": ["Only lectures have a lecture number."]}
            )
        if data["kind"] == "umbrella" and data.get("session_type") is not None:
            raise serializers.ValidationError(
                {"session_type": ["Only lecture files have a session type."]}
            )
        return data

    def validate_file(self, upload):
        content_type = upload_content_type(upload)
        if content_type is None:
            raise serializers.ValidationError("Unsupported content type.")
        upload.content_type = content_type
        return upload


UPLOAD_TYPES = {"application/pdf", "text/plain", "text/markdown"}
# Browsers often send Markdown and text files without a specific type.
GENERIC_TYPES = {"", "application/octet-stream"}
TYPE_BY_EXTENSION = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
}


def upload_content_type(upload):
    """The parseable type of an upload, or None. A generic browser type falls back to the extension."""
    declared = (upload.content_type or "").split(";")[0].strip().lower()
    if declared in UPLOAD_TYPES:
        return declared
    if declared in GENERIC_TYPES:
        name = (upload.name or "").lower()
        return next(
            (kind for ext, kind in TYPE_BY_EXTENSION.items() if name.endswith(ext)),
            None,
        )
    return None


class LectureNumberRequest(StrictSerializer):
    lecture_number = serializers.IntegerField(
        min_value=1, max_value=200, allow_null=True
    )


class MaterialImportResult(serializers.Serializer):
    material_version_id = serializers.CharField(allow_null=True)
    duplicate_of = serializers.CharField(allow_null=True)
    pages = serializers.IntegerField(min_value=0)
    chunks = serializers.IntegerField(min_value=0)
    ocr_pages_needed = serializers.ListField(
        child=serializers.IntegerField(min_value=1)
    )

    def to_internal_value(self, data):
        if not isinstance(data, dict) or set(data) != set(self.fields):
            raise serializers.ValidationError("Unexpected result fields.")
        if any(
            data[key] is not None and not isinstance(data[key], str)
            for key in ("material_version_id", "duplicate_of")
        ):
            raise serializers.ValidationError("Invalid result identifier.")
        if any(type(data[key]) is not int for key in ("pages", "chunks")):
            raise serializers.ValidationError("Invalid result counts.")
        if not isinstance(data["ocr_pages_needed"], list) or any(
            type(page) is not int for page in data["ocr_pages_needed"]
        ):
            raise serializers.ValidationError("Invalid OCR page numbers.")
        return super().to_internal_value(data)
