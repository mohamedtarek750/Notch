"""Admin curriculum endpoints (/api/v1/admin/curricula...). Staff or superuser accounts only.

Anyone else gets the same generic 404 as an unknown resource. Writes require CSRF (AccountAPIView).
Instructor concept confidence and auto-publication rules play no part here: a curriculum version
is published only by an explicit admin request naming the reviewed revision.
"""

from django.http import Http404
from rest_framework import serializers
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from apps.accounts.serializers import StrictSerializer
from apps.accounts.services import audit
from apps.reference.models import RefMembership

from . import academic, curriculum
from .models import ACADEMIC_STATUSES
from .views import CatalogAPIView, _audit_reference, _validated


class IsCurriculumAdmin(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_active and (user.is_staff or user.is_superuser)):
            raise Http404
        return True


class DraftCreateRequest(StrictSerializer):
    curriculum = serializers.JSONField()


class DraftReviseRequest(StrictSerializer):
    base_revision = serializers.IntegerField(min_value=1)
    curriculum = serializers.JSONField()


class PublishRequest(StrictSerializer):
    revision = serializers.IntegerField(min_value=1)
    acknowledge_warnings = serializers.BooleanField(default=False)


class ListQuery(StrictSerializer):
    major_id = serializers.CharField(max_length=160, required=False)


class CurriculumAdminView(CatalogAPIView):
    permission_classes = [*CatalogAPIView.permission_classes, IsCurriculumAdmin]

    def audit_hook(self, request):
        def hook(action, major_id):
            audit(request.user, action, "major", _audit_reference(major_id))
        return hook


class CurriculaView(CurriculumAdminView):
    def get(self, request):
        query = _validated(ListQuery, request.query_params)
        return Response(curriculum.list_curricula(query.get("major_id")))


class DraftsView(CurriculumAdminView):
    def post(self, request):
        data = _validated(DraftCreateRequest, request.data)
        return Response(curriculum.create_draft(data["curriculum"], audit=self.audit_hook(request)), status=201)


class DraftView(CurriculumAdminView):
    def get(self, request, draftId):
        return Response(curriculum.get_draft(draftId))

    def put(self, request, draftId):
        data = _validated(DraftReviseRequest, request.data)
        return Response(curriculum.revise_draft(
            draftId, data["base_revision"], data["curriculum"], audit=self.audit_hook(request)
        ))


class DraftPublishView(CurriculumAdminView):
    def post(self, request, draftId):
        data = _validated(PublishRequest, request.data)
        return Response(curriculum.publish_draft(
            draftId, data["revision"], data["acknowledge_warnings"], audit=self.audit_hook(request)
        ), status=201)


class ReleaseView(CurriculumAdminView):
    def get(self, request, majorId, version):
        if not version.isdigit() or len(version) > 6:
            raise Http404
        return Response(curriculum.get_release(majorId, int(version)))


class AssignRequest(StrictSerializer):
    major_id = serializers.CharField(max_length=160)
    version = serializers.IntegerField(min_value=1)


class AcademicRecordRequest(StrictSerializer):
    course_code = serializers.CharField(min_length=3, max_length=20)
    term = serializers.CharField(min_length=1, max_length=60)
    status = serializers.ChoiceField(choices=ACADEMIC_STATUSES)


class StudentAdminView(CurriculumAdminView):
    def account_audit(self, request):
        def hook(action, account):
            audit(request.user, action, "account", str(account.id))
        return hook


class StudentCurriculumView(StudentAdminView):
    """The student's assignment history and verified academic records; POST assigns a version."""

    def get(self, request, studentId):
        return Response(academic.student_history(studentId))

    def post(self, request, studentId):
        data = _validated(AssignRequest, request.data)
        return Response(academic.assign_curriculum(
            request.user, studentId, data["major_id"], data["version"], audit=self.account_audit(request)
        ), status=201)


class StudentAcademicRecordsView(StudentAdminView):
    def post(self, request, studentId):
        data = _validated(AcademicRecordRequest, request.data)
        return Response(academic.record_status(
            request.user, studentId, data["course_code"], data["term"], data["status"], audit=self.account_audit(request)
        ), status=201)


class IsActiveStudent(BasePermission):
    def has_permission(self, request, view):
        member = RefMembership.objects.filter(user_id=request.user.ref_user_id, active=True).first()
        if member is None or member.role != "student":
            raise Http404
        return True


class RoadmapView(CatalogAPIView):
    """GET /me/roadmap: the signed-in student's own academic roadmap (published curriculum only)."""

    permission_classes = [*CatalogAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        return Response(academic.roadmap(request.user))
