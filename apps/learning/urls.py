from django.urls import path

from .api import (
    AttemptView,
    ExamFinishView,
    ExamPlanView,
    ExamReadinessView,
    ExamStartView,
    GraphView,
    HintView,
    JobPollView,
    MockFinishView,
    MockStartView,
    PathView,
    PracticeView,
    ResearchExportView,
    SessionCompleteView,
    SurveyView,
    TutorView,
)
from .continuity import PositionView, SessionSummaryView
from .dashboard import LearningActivityView, LearningHistoryView, LearningOverviewView
from .diagnosis import DiagnosisActionView, DiagnosisView
from .learning_page import (
    ExplanationView,
    LectureDocumentView,
    NextView,
    PrerequisiteWarningView,
    ReadinessView,
    StructureView,
)
from .studio_events import StudioEventView
from .teaching import TeachingActionView, TeachingSessionView

urlpatterns = [
    path("me/learning/history", LearningHistoryView.as_view(), name="me-learning-history"),
    path("me/learning/activity", LearningActivityView.as_view(), name="me-learning-activity"),
    path("me/learning/overview", LearningOverviewView.as_view(), name="me-learning-overview"),
    path("courses/<str:course_id>/tutor", TutorView.as_view()),
    path("jobs/<uuid:job_id>", JobPollView.as_view()),
    path("courses/<str:course_id>/posttest/start", ExamStartView.as_view()),
    path("courses/<str:course_id>/posttest/finish", ExamFinishView.as_view()),
    path("courses/<str:course_id>/mock-exams/<str:exam_id>/start", MockStartView.as_view()),
    path("courses/<str:course_id>/mock-exams/<str:exam_id>/finish", MockFinishView.as_view()),
    path("courses/<str:course_id>/exam-plan", ExamPlanView.as_view()),
    path("courses/<str:course_id>/readiness", ExamReadinessView.as_view()),
    path("courses/<str:course_id>/survey", SurveyView.as_view()),
    path("courses/<str:course_id>/sessions/<uuid:session_id>/complete", SessionCompleteView.as_view()),
    path("courses/<str:course_id>/research-export", ResearchExportView.as_view()),
    path("courses/<str:course_id>/path", PathView.as_view(), name="learning-path"),
    path("courses/<str:course_id>/graph", GraphView.as_view(), name="learning-graph"),
    path("courses/<str:course_id>/practice/next", PracticeView.as_view(), name="learning-practice"),
    path("courses/<str:course_id>/attempts", AttemptView.as_view(), name="learning-attempt"),
    path("courses/<str:course_id>/hints", HintView.as_view(), name="learning-hint"),
    path("courses/<str:course_id>/learning/structure", StructureView.as_view(), name="learning-structure"),
    path("courses/<str:course_id>/learning/teaching", TeachingSessionView.as_view(), name="learning-teaching"),
    path("courses/<str:course_id>/learning/teaching/<uuid:session_id>/actions", TeachingActionView.as_view(), name="learning-teaching-action"),
    path("courses/<str:course_id>/lectures/<str:key>/document", LectureDocumentView.as_view(), name="learning-lecture-document"),
    path("courses/<str:course_id>/learning/readiness", ReadinessView.as_view(), name="learning-readiness"),
    path("courses/<str:course_id>/learning/next", NextView.as_view(), name="learning-next"),
    path("courses/<str:course_id>/learning/prerequisite-warnings", PrerequisiteWarningView.as_view(), name="learning-prerequisite-warnings"),
    path("courses/<str:course_id>/learning/explanations", ExplanationView.as_view(), name="learning-explanations"),
    path("courses/<str:course_id>/learning/studio-events", StudioEventView.as_view(), name="learning-studio-events"),
    path("courses/<str:course_id>/learning/position", PositionView.as_view(), name="learning-position"),
    path("courses/<str:course_id>/learning/sessions/<str:key>/summary", SessionSummaryView.as_view(), name="learning-session-summary"),
    path("courses/<str:course_id>/learning/diagnosis", DiagnosisView.as_view(), name="learning-diagnosis"),
    path("courses/<str:course_id>/learning/diagnosis/<uuid:episode_id>/<str:action>", DiagnosisActionView.as_view(), name="learning-diagnosis-action"),
]





