"""Catalog endpoints: faculty -> major -> course, study map, prerequisites, enrollment.

Every view extends AccountAPIView (session auth, CSRF on writes, BoundedJSONParser, project
error envelope). Authorization runs before body validation, and every out-of-scope or unknown
resource answers the same generic 404 so nothing about other courses or tenants leaks.
"""

import hashlib
import re

from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response
from rest_framework.views import set_rollback

from apps.accounts.api import AccountAPIView, me_for
from apps.accounts.permissions import IsCourseInstructor
from apps.accounts.services import ROLES, audit, get_or_create_learner
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefCourseAccess, RefMembership
from apps.reference.records import RecordRepository

from . import services
from .serializers import (
    CourseCreateRequest,
    CourseMajorRequest,
    CoursePrerequisitesRequest,
    FacultyCreateRequest,
    MajorCreateRequest,
    NoBody,
    PageQuery,
    StudyMapImportRequest,
)

NOT_FOUND = {"error": {"code": "not_found", "message": "Resource not found.", "details": {}}}
_AUDIT_ENTITY = {
    "catalog.faculty_created": "faculty",
    "catalog.major_created": "major",
    "catalog.course_created": "course",
    "catalog.course_assigned": "course",
    "catalog.prerequisites_set": "course",
    "catalog.study_map_imported": "major",
}


def _validated(serializer_cls, data):
    serializer = serializer_cls(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def _active_role(account):
    member = RefMembership.objects.filter(user_id=account.ref_user_id, active=True).first()
    if member is None or member.role not in ROLES:
        raise Http404
    return member.role


def _catalog_context(account):
    return services.CatalogContext(user_id=account.ref_user_id, role=_active_role(account))


_AUDIT_SAFE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9:._-]{0,159}")


def _audit_reference(entity_id):
    """Opaque legacy ids (spaces, non-ASCII) cannot go into the accounts audit as they are.

    The audit stores a stable digest instead: it still correlates events on one record and
    carries none of the id's text.
    """
    entity_id = str(entity_id)
    if _AUDIT_SAFE_ID.fullmatch(entity_id):
        return entity_id
    return "opaque:" + hashlib.sha256(entity_id.encode("utf-8", "surrogatepass")).hexdigest()[:32]


def _audit_for(account):
    """Bind the service audit hook to the acting account: machine codes and ids only."""

    def callback(actor_id, action, entity_id):
        if actor_id != account.ref_user_id:
            raise ValueError("Audit actor does not match the session account.")
        audit(account, action, _AUDIT_ENTITY[action], _audit_reference(entity_id))

    return callback


class ValidRouteIds(BasePermission):
    """Ids with NUL bytes or over 160 characters cannot exist: same 404 as any unknown id."""

    def has_permission(self, request, view):
        if any(chr(0) in value or len(value) > 160 for value in view.kwargs.values()):
            raise Http404
        return True


class CatalogAccess(BasePermission):
    """Reads: any active member. Writes: an instructor with can_publish on some course."""

    def has_permission(self, request, view):
        context = _catalog_context(request.user)  # 404 without an active membership
        if request.method not in SAFE_METHODS:
            try:
                services._require_publisher(context)
            except services.CatalogError:
                raise Http404 from None
        return True


class CatalogAPIView(AccountAPIView):
    permission_classes = [*AccountAPIView.permission_classes, ValidRouteIds]

    def handle_exception(self, exc):
        if isinstance(exc, services.CatalogError):
            set_rollback()
            if exc.status == 404:
                return Response(NOT_FOUND, status=404)
            body = {"error": {"code": exc.code, "message": exc.message, "details": exc.details}}
            return Response(body, status=exc.status)
        return super().handle_exception(exc)

    def context(self, request):
        return _catalog_context(request.user)

    def audit(self, request):
        return _audit_for(request.user)


class CatalogStructureView(CatalogAPIView):
    permission_classes = [*CatalogAPIView.permission_classes, CatalogAccess]


class FacultiesView(CatalogStructureView):
    def get(self, request):
        return Response(services.list_faculties())

    def post(self, request):
        data = _validated(FacultyCreateRequest, request.data)
        result = services.create_faculty(
            self.context(request), data["name"], audit=self.audit(request)
        )
        return Response(result, status=201)


class MajorsView(CatalogStructureView):
    def post(self, request):
        data = _validated(MajorCreateRequest, request.data)
        result = services.create_major(
            self.context(request), data["faculty_id"], data["name"], audit=self.audit(request)
        )
        return Response(result, status=201)


class StudyMapView(CatalogStructureView):
    def get(self, request, majorId):
        return Response(services.get_study_map(self.context(request), majorId))

    def put(self, request, majorId):
        data = _validated(StudyMapImportRequest, request.data)
        result = services.import_study_map(
            self.context(request), majorId, data["terms"], audit=self.audit(request)
        )
        return Response(result)


class CatalogCoursesView(CatalogStructureView):
    def post(self, request):
        data = _validated(CourseCreateRequest, request.data)
        result = services.create_course(
            self.context(request),
            data["major_id"],
            data["title"],
            data.get("code"),
            audit=self.audit(request),
        )
        return Response(result, status=201)


class CoursesView(CatalogStructureView):
    def get(self, request):
        query = _validated(PageQuery, request.query_params.dict())
        page = services.list_visible_courses(
            self.context(request), limit=query["limit"], cursor=query.get("cursor")
        )
        return Response(page)


class CoursePublisherView(CatalogAPIView):
    """Writes on one existing course: instructor with can_publish on that course."""

    permission_classes = [*CatalogAPIView.permission_classes, IsCourseInstructor]
    required_course_capability = "can_publish"


class CourseMajorView(CoursePublisherView):
    def put(self, request, courseId):
        data = _validated(CourseMajorRequest, request.data)
        result = services.assign_course_major(
            self.context(request), courseId, data["major_id"], audit=self.audit(request)
        )
        return Response(result)


class CoursePrerequisitesView(CoursePublisherView):
    def put(self, request, courseId):
        data = _validated(CoursePrerequisitesRequest, request.data)
        result = services.set_course_prerequisites(
            self.context(request), courseId, data["prerequisites"], audit=self.audit(request)
        )
        return Response(result)


def _enroll(account, course_id):
    """Create the student's course access once; never revive a revoked or foreign-role row.

    D28: an already enrolled student gets 200 even when the course closed since; a caller
    without access needs an open course. The course_access insert and the learner row use
    separate savepoints (separate transaction ids), and no account row is locked or written,
    so no xmin/xmax join can pair the account with its learner after a delink (D26).
    """
    if _active_role(account) != "student":
        raise Http404
    course = RecordRepository().get_course(course_id)
    if course is None:
        raise Http404
    access = RefCourseAccess.objects.filter(user_id=account.ref_user_id, course_id=course_id)
    if not access.exists():
        if not course.data.openEnrollment:
            raise Http404
        try:
            with transaction.atomic():
                RefCourseAccess(
                    tenant_id=require_tenant_id(),
                    user_id=account.ref_user_id,
                    course_id=course_id,
                    access_role="student",
                    active=True,
                    can_review=False,
                    can_publish=False,
                ).save(force_insert=True)
        except IntegrityError:
            pass  # a concurrent enroll won the insert; the checks below read its row
    if not access.filter(access_role="student", active=True).exists():
        raise Http404
    get_or_create_learner(account, course_id)


class EnrollView(CatalogAPIView):
    def post(self, request, courseId):
        _validated(NoBody, request.data)
        _enroll(request.user, courseId)
        return Response(me_for(request.user))
