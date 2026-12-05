from django.conf import settings
from django.db import transaction
from django.http import Http404
from rest_framework.exceptions import APIException, NotAuthenticated
from rest_framework.permissions import BasePermission

from apps.core.middleware import tenant_context
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership

from .models import ConsentRecord, Learner
from .services import course_access


class ConsentRequired(APIException):
    status_code = 409
    default_code = "consent_required"
    default_detail = "Active consent is required."


@transaction.atomic
def require_active_consent(account, course_id):
    """Call inside the transaction that writes events; lock until that write commits."""
    if not account or not account.is_authenticated:
        raise NotAuthenticated()
    course_access(account, course_id, "student")
    learner = Learner.objects.select_for_update().filter(account=account, course_id=course_id, status="active").first()
    if learner is None:
        raise ConsentRequired()
    active = ConsentRecord.objects.filter(
        learner=learner,
        course_id=course_id, status="active", form_version=settings.CONSENT_VERSION,
    ).exists()
    if not active:
        raise ConsentRequired()


class IsCourseStudent(BasePermission):
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            raise NotAuthenticated()
        course_id = _route_id(view, "course_id", "courseId")
        if course_id is None:
            raise Http404
        course_access(request.user, course_id, "student")
        return True


class IsCourseInstructor(BasePermission):
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            raise NotAuthenticated()
        course_id = _route_id(view, "course_id", "courseId")
        if course_id is None:
            raise Http404
        access = course_access(request.user, course_id, "instructor")
        capability = getattr(view, "required_course_capability", None)
        if capability is not None:
            if capability not in {"can_review", "can_publish"} or not getattr(access, capability):
                raise Http404
        return True


class IsAssignedAdvisor(BasePermission):
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            raise NotAuthenticated()
        with tenant_context():
            advisor_id = request.user.ref_user_id
            student_id = _route_id(view, "student_id", "studentId")
            course_id = _route_id(view, "course_id", "courseId")
            if student_id is None and course_id is None:
                raise Http404
            member = RefMembership.objects.filter(user_id=advisor_id, role="advisor", active=True).exists()
            assigned = RefAdvisorAssignment.objects.filter(advisor_id=advisor_id, active=True)
            if student_id is not None:
                assigned = assigned.filter(student_id=student_id)
            students = RefMembership.objects.filter(active=True, user_id__in=assigned.values("student_id"))
            if course_id is not None:
                students = students.filter(user_id__in=RefCourseAccess.objects.filter(
                    course_id=course_id, active=True, access_role="student",
                ).values("user_id"))
            if not member or not students.exists():
                raise Http404
        return True


def _route_id(view, snake_name, camel_name):
    kwargs = getattr(view, "kwargs", None) or {}
    if not isinstance(kwargs, dict):
        raise Http404
    values = [kwargs.get(key) for key in (snake_name, camel_name) if kwargs.get(key) is not None]
    if not values:
        return None
    if any(not isinstance(value, str) or not value or len(value) > 160 for value in values):
        raise Http404
    if any(value != values[0] for value in values):
        raise Http404
    return values[0]
