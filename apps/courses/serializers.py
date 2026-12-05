"""Strict request serializers for the catalog endpoints (openapi.yaml, /catalog/* and /courses/*).

They reuse apps.accounts.StrictSerializer, so D9 keys raise forbidden_field and unknown keys
raise validation_error exactly as in the account endpoints. Limits mirror the stored record
schemas (Bilingual 1500) so the service layer never has to reject what a serializer accepted.
"""

from rest_framework import serializers

from apps.accounts.serializers import StrictSerializer

ID_MAX = 160
BILINGUAL_MAX = 1500  # apps.reference.schemas.Bilingual; openapi.yaml says 5000 (reported)


class BilingualRequest(StrictSerializer):
    ar = serializers.CharField(min_length=1, max_length=BILINGUAL_MAX)
    en = serializers.CharField(min_length=1, max_length=BILINGUAL_MAX)


class FacultyCreateRequest(StrictSerializer):
    identity_fields = ("name",)  # `name` is a bilingual text object here, not a person's name
    name = BilingualRequest()


class MajorCreateRequest(StrictSerializer):
    identity_fields = ("name",)
    faculty_id = serializers.CharField(max_length=ID_MAX)
    name = BilingualRequest()


class CourseCreateRequest(StrictSerializer):
    major_id = serializers.CharField(max_length=ID_MAX)
    code = serializers.CharField(min_length=2, max_length=20, required=False)
    title = BilingualRequest()


class CourseMajorRequest(StrictSerializer):
    major_id = serializers.CharField(max_length=ID_MAX)


class CoursePrerequisitesRequest(StrictSerializer):
    prerequisites = serializers.ListField(
        child=serializers.CharField(max_length=ID_MAX), max_length=8, allow_empty=True
    )


class StudyMapCourseRequest(StrictSerializer):
    code = serializers.CharField(min_length=2, max_length=20)
    title = serializers.CharField(min_length=2, max_length=120)
    requires = serializers.ListField(
        child=serializers.CharField(min_length=2, max_length=20), max_length=8, allow_empty=True
    )


class StudyMapTermRequest(StrictSerializer):
    label = serializers.CharField(min_length=1, max_length=60)
    courses = serializers.ListField(
        child=StudyMapCourseRequest(), min_length=1, max_length=20
    )


class StudyMapImportRequest(StrictSerializer):
    terms = serializers.ListField(child=StudyMapTermRequest(), min_length=1, max_length=16)


class PageQuery(StrictSerializer):
    limit = serializers.IntegerField(min_value=1, max_value=200, default=50)
    cursor = serializers.CharField(max_length=512, required=False)


class NoBody(StrictSerializer):
    """POST bodies that carry nothing (enroll): any key is rejected."""
