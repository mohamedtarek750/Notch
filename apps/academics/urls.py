from django.urls import path

from .views import (
    ActivitiesView,
    ActivityPublishView,
    ActivityStatusView,
    ActivityView,
    PlannerView,
)

ACTIVITY = "courses/<str:courseId>/activities/<uuid:activityId>"

urlpatterns = [
    path("courses/<str:courseId>/activities", ActivitiesView.as_view(), name="academics-activities"),
    path(ACTIVITY, ActivityView.as_view(), name="academics-activity"),
    path(f"{ACTIVITY}/publish", ActivityPublishView.as_view(), name="academics-activity-publish"),
    path(f"{ACTIVITY}/unpublish", ActivityStatusView.as_view(target="draft"), name="academics-activity-unpublish"),
    path(f"{ACTIVITY}/archive", ActivityStatusView.as_view(target="archived"), name="academics-activity-archive"),
    path("me/planner", PlannerView.as_view(), name="academics-planner"),
]
