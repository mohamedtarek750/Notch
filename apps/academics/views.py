"""Activity endpoints. Course paths answer 404 to anyone without an active grant on the course.

One collection serves both roles: course instructors see every activity, drafts included; enrolled
students see published activities only, without drafts' or instructors' fields.
"""

from datetime import datetime, time, timedelta

from django.http import Http404
from django.utils import timezone
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView, validated
from apps.accounts.models import Learner
from apps.accounts.services import course_access
from apps.core.middleware import tenant_context
from apps.courses.curriculum_views import IsActiveStudent
from apps.learning.dashboard import CAIRO
from apps.learning.student_plan import reconcile_weekly_items, week_start
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository
from apps.staff.pagination import paginate

from . import services
from .domain import (
    TIMEZONE,
    WEEK_START_DAY,
    WEEKDAY_NAMES,
    availability,
    instructor_view,
    student_view,
)
from .models import Activity
from .serializers import (
    ActivityCreateRequest,
    ActivityListQuery,
    ActivityUpdateRequest,
    PlannerQuery,
    PublishRequest,
)

ASSESSMENTS = ("quiz", "exam")
DEFAULT_PAST_DAYS = 30
DEFAULT_AHEAD_DAYS = 120
MAX_WINDOW_DAYS = 366


def checked_ids(kwargs):
    if any(isinstance(value, str) and ("\x00" in value or len(value) > 160) for value in kwargs.values()):
        raise Http404


def role_in(user, course_id):
    """'instructor' or 'student' for an active grant on an existing course; 404 otherwise."""
    access = course_access(user, course_id)
    if access.access_role not in ("instructor", "student") or RecordRepository().get_course(course_id) is None:
        raise Http404
    return access.access_role


def page_response(rows, params, scope, render):
    page, cursor = paginate(rows, {k: v for k, v in params.items() if k in ("limit", "cursor")},
                            scope=scope, key=lambda row: str(row.pk))
    return Response({"items": [render(row) for row in page], "next_cursor": cursor})


class ActivitiesView(AccountAPIView):
    def get(self, request, courseId):
        checked_ids(self.kwargs)
        role = role_in(request.user, courseId)
        query = ActivityListQuery(data=request.query_params.dict())
        query.is_valid(raise_exception=True)
        filters = query.validated_data
        rows = Activity.objects.filter(course_id=courseId)
        if role == "student":
            rows = rows.filter(status="published")
        elif "status" in filters:
            rows = rows.filter(status=filters["status"])
        if "kind" in filters:
            rows = rows.filter(kind=filters["kind"])
        if filters.get("group") == "assessments":
            rows = rows.filter(kind__in=ASSESSMENTS)
        elif filters.get("group") == "assignments":
            rows = rows.exclude(kind__in=ASSESSMENTS)
        rows = list(rows.order_by("due_at", "created_at", "id"))
        now = timezone.now()
        render = instructor_view if role == "instructor" else (lambda row: student_view(row, now))
        return page_response(rows, request.query_params, f"activities:{role}:{courseId}", render)

    def post(self, request, courseId):
        checked_ids(self.kwargs)
        row = services.create_activity(request.user, courseId, validated(ActivityCreateRequest, request))
        return Response(instructor_view(row), status=201)


class ActivityView(AccountAPIView):
    def get(self, request, courseId, activityId):
        checked_ids(self.kwargs)
        role = role_in(request.user, courseId)
        if role == "student":
            return Response(student_view(services.activity_for(courseId, activityId, status="published"),
                                         timezone.now(), detail=True))
        return Response(instructor_view(services.activity_for(courseId, activityId)))

    def patch(self, request, courseId, activityId):
        checked_ids(self.kwargs)
        data = validated(ActivityUpdateRequest, request)
        return Response(instructor_view(services.update_activity(request.user, courseId, activityId, data)))


class ActivityPublishView(AccountAPIView):
    def post(self, request, courseId, activityId):
        checked_ids(self.kwargs)
        confirmed = validated(PublishRequest, request)["policy_confirmed"]
        return Response(instructor_view(services.publish_activity(request.user, courseId, activityId, confirmed)))


class ActivityStatusView(AccountAPIView):
    target = None

    def post(self, request, courseId, activityId):
        checked_ids(self.kwargs)
        return Response(instructor_view(services.set_status(request.user, courseId, activityId, self.target)))


def cairo_midnight(day):
    return datetime.combine(day, time(0), tzinfo=CAIRO)


class PlannerView(AccountAPIView):
    """GET /me/planner: published activities of the student's active courses, one query, server-ordered.

    Dated by due time within [from, to] Cairo days. `view=attention` keeps what the student can still
    act on (open or in the late window), late first. Offline activities are scheduled events, never tasks.
    """

    permission_classes = [*AccountAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        query = PlannerQuery(data=request.query_params.dict())
        query.is_valid(raise_exception=True)
        data = query.validated_data
        now = timezone.now()
        today = now.astimezone(CAIRO).date()
        start = data.get("start", today - timedelta(days=DEFAULT_PAST_DAYS))
        end = data.get("end", today + timedelta(days=DEFAULT_AHEAD_DAYS))
        if end < start or (end - start).days > MAX_WINDOW_DAYS:
            raise services.invalid("to", "invalid_window", f"The window must run forward, at most {MAX_WINDOW_DAYS} days.")
        with tenant_context():
            courses = set(RefCourseAccess.objects.filter(
                user_id=request.user.ref_user_id, access_role="student", active=True,
            ).values_list("course_id", flat=True))
        if "course_id" in data:
            if data["course_id"] not in courses:
                raise Http404
            courses = {data["course_id"]}
        rows = list(Activity.objects.filter(
            course_id__in=courses, status="published",
            due_at__gte=cairo_midnight(start), due_at__lt=cairo_midnight(end + timedelta(days=1)),
        ))
        if data["view"] == "attention":
            rows = [row for row in rows if row.delivery != "offline" and availability(row, now) in ("open", "late")]
        rank = {"late": 0, "open": 1, "upcoming": 1, "closed": 2}
        rows.sort(key=lambda row: (rank[availability(row, now)], row.due_at, str(row.pk)))
        titles = {}
        for course_id in {row.course_id for row in rows}:
            course = RecordRepository().get_course(course_id)
            titles[course_id] = {"ar": course.data.title.ar, "en": course.data.title.en} if course else None
        items = []
        for row in rows[: data["limit"]]:
            item = student_view(row, now)
            item["course"] = {"id": row.course_id, "title": titles[row.course_id]}
            item["actionable"] = row.delivery != "offline" and item["availability"] in ("open", "late")
            items.append(item)
        current_week = week_start(now)
        adaptive_items = []
        if current_week <= end and current_week + timedelta(days=6) >= start:
            learners = list(Learner.objects.filter(
                account=request.user, status="active", course_id__in=courses,
            ).order_by("course_id"))
            adaptive_items = reconcile_weekly_items(learners, now)
        return Response({
            "timezone": TIMEZONE, "week_start": WEEKDAY_NAMES[WEEK_START_DAY], "generated_at": now.isoformat(),
            "from": start.isoformat(), "to": end.isoformat(), "items": items,
            "adaptive_items": adaptive_items,
        })

