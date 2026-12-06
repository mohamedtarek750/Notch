from django.urls import path
from .student_portal import StudentCoursesView

from .curriculum_views import (
    CurriculaView,
    DraftPublishView,
    DraftsView,
    DraftView,
    ReleaseView,
    RoadmapView,
    StudentAcademicRecordsView,
    StudentCurriculumView,
)
from .views import (
    CatalogCoursesView,
    CourseMajorView,
    CoursePrerequisitesView,
    CoursesView,
    EnrollView,
    FacultiesView,
    MajorsView,
    StudyMapView,
)

urlpatterns = [
    path("me/courses", StudentCoursesView.as_view(), name="student-current-courses"),
    path("catalog/faculties", FacultiesView.as_view(), name="catalog-faculties"),
    path("catalog/majors", MajorsView.as_view(), name="catalog-majors"),
    path("catalog/majors/<str:majorId>/study-map", StudyMapView.as_view(), name="catalog-study-map"),
    path("catalog/courses", CatalogCoursesView.as_view(), name="catalog-courses"),
    path("courses", CoursesView.as_view(), name="courses"),
    path("courses/<str:courseId>/major", CourseMajorView.as_view(), name="course-major"),
    path(
        "courses/<str:courseId>/prerequisites",
        CoursePrerequisitesView.as_view(),
        name="course-prerequisites",
    ),
    path("courses/<str:courseId>/enroll", EnrollView.as_view(), name="course-enroll"),
    path("admin/curricula", CurriculaView.as_view(), name="admin-curricula"),
    path("admin/curricula/drafts", DraftsView.as_view(), name="admin-curriculum-drafts"),
    path("admin/curricula/drafts/<str:draftId>", DraftView.as_view(), name="admin-curriculum-draft"),
    path("admin/curricula/drafts/<str:draftId>/publish", DraftPublishView.as_view(), name="admin-curriculum-publish"),
    path("admin/students/<str:studentId>/curriculum", StudentCurriculumView.as_view(), name="admin-student-curriculum"),
    path("admin/students/<str:studentId>/academic-records", StudentAcademicRecordsView.as_view(),
         name="admin-student-academic-records"),
    path("me/roadmap", RoadmapView.as_view(), name="me-roadmap"),
    path("admin/curricula/<str:majorId>/versions/<str:version>", ReleaseView.as_view(), name="admin-curriculum-release"),
]
