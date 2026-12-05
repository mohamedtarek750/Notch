from django.urls import path

from .views import (
    BuildsView,
    BuildView,
    ConfidenceDecisionView,
    ConfidenceView,
    EdgeReviewView,
    ProposalView,
    PublishView,
)

urlpatterns = [
    path("courses/<str:courseId>/knowledge/proposal", ProposalView.as_view(), name="knowledge-proposal"),
    path("courses/<str:courseId>/knowledge/builds", BuildsView.as_view(), name="knowledge-builds"),
    path("courses/<str:courseId>/knowledge/builds/<str:jobId>", BuildView.as_view(), name="knowledge-build"),
    path("courses/<str:courseId>/knowledge/edges/review", EdgeReviewView.as_view(), name="knowledge-edge-review"),
    path("courses/<str:courseId>/knowledge/publish", PublishView.as_view(), name="knowledge-publish"),
    path("courses/<str:courseId>/knowledge/confidence", ConfidenceView.as_view(), name="knowledge-confidence"),
    path("courses/<str:courseId>/knowledge/confidence/<str:proposalId>", ConfidenceDecisionView.as_view(),
         name="knowledge-confidence-decision"),
]
