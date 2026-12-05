from django.contrib import admin
from django.http import Http404
from django.urls import include, path
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.api import AccountAPIView, AccountSessionAuthentication
from apps.accounts.permissions import (
    IsAssignedAdvisor,
    IsCourseInstructor,
    IsCourseStudent,
    require_active_consent,
)


class EventStub(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def post(self, request, course_id):
        require_active_consent(request.user, course_id)
        return Response({"accepted": True})


class StudentStub(AccountAPIView):
    permission_classes = [IsCourseStudent]

    def get(self, request, course_id):
        return Response({})


class InstructorStub(AccountAPIView):
    permission_classes = [IsCourseInstructor]

    def get(self, request, course_id):
        return Response({})


class ReviewStub(InstructorStub):
    required_course_capability = "can_review"


class PublishStub(InstructorStub):
    required_course_capability = "can_publish"


class AdvisorStub(AccountAPIView):
    permission_classes = [IsAssignedAdvisor]

    def get(self, request, **kwargs):
        return Response({})

    def post(self, request, **kwargs):
        return Response({}, status=201)


class PlainDRFStub(APIView):
    authentication_classes = [AccountSessionAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        raise Http404

    def post(self, request):
        return Response({})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("apps.core.urls")),
    path("api/v1/", include("apps.accounts.urls")),
    path("stub/<str:course_id>/event", EventStub.as_view()),
    path("stub/<str:course_id>/student", StudentStub.as_view()),
    path("stub/<str:course_id>/instructor", InstructorStub.as_view()),
    path("stub/<str:course_id>/review", ReviewStub.as_view()),
    path("stub/<str:course_id>/publish", PublishStub.as_view()),
    path("advisor/students/<str:studentId>", AdvisorStub.as_view()),
    path("advisor/students/<str:studentId>/notes", AdvisorStub.as_view()),
    path("courses/<str:courseId>/graph", AdvisorStub.as_view()),
    path("plain/private", PlainDRFStub.as_view()),
]
