from django.urls import path, re_path

from . import views

PEOPLE = r"(?P<people>students|instructors|advisors)"
# Opaque ids: anything but "/", at most 160 characters (the same limit as the reference tables).
ID = r"[^/]{1,160}"

urlpatterns = [
    path("academic-terms/current", views.CurrentTermView.as_view(), name="academic-term-current"),
    path("admin/dashboard", views.DashboardView.as_view(), name="admin-dashboard"),
    path("admin/settings/public", views.PublicSettingsView.as_view(), name="admin-settings-public"),
    path("admin/settings", views.SettingsView.as_view(), name="admin-settings"),
    path("admin/me/password", views.OwnPasswordView.as_view(), name="admin-own-password"),
    path("admin/catalog", views.CatalogView.as_view(), name="admin-catalog"),
    path("admin/faculties", views.FacultiesView.as_view(), name="admin-faculties"),
    re_path(rf"^admin/faculties/(?P<facultyId>{ID})$", views.FacultyView.as_view(), name="admin-faculty"),
    path("admin/majors", views.MajorsView.as_view(), name="admin-majors"),
    re_path(rf"^admin/majors/(?P<majorId>{ID})$", views.MajorView.as_view(), name="admin-major"),
    path("admin/courses", views.CoursesView.as_view(), name="admin-courses"),
    re_path(rf"^admin/courses/(?P<courseId>{ID})$", views.CourseView.as_view(), name="admin-course"),
    path("admin/enrollments", views.EnrollmentsView.as_view(), name="admin-enrollments"),
    path("admin/enrollments/remove", views.EnrollmentsRemoveView.as_view(), name="admin-enrollments-remove"),
    path("admin/teaching", views.TeachingView.as_view(), name="admin-teaching"),
    path("admin/teaching/remove", views.TeachingRemoveView.as_view(), name="admin-teaching-remove"),
    path("admin/advising", views.AdvisingView.as_view(), name="admin-advising"),
    path("admin/advising/remove", views.AdvisingRemoveView.as_view(), name="admin-advising-remove"),
    path("admin/terms", views.TermsView.as_view(), name="admin-terms"),
    re_path(rf"^admin/terms/(?P<termId>{ID})/current$", views.TermCurrentView.as_view(), name="admin-term-current"),
    re_path(rf"^admin/terms/(?P<termId>{ID})$", views.TermView.as_view(), name="admin-term"),
    path("admin/curricula-overview", views.CurriculaOverviewView.as_view(), name="admin-curricula-overview"),
    path("admin/reports", views.ReportsView.as_view(), name="admin-reports"),
    re_path(r"^admin/exports/(?P<dataset>[a-z]{1,20})$", views.ExportView.as_view(), name="admin-export"),
    path("admin/activity", views.ActivityView.as_view(), name="admin-activity"),
    path("admin/administrators", views.AdministratorsView.as_view(), name="admin-administrators"),
    re_path(rf"^admin/administrators/(?P<accountId>{ID})/groups$", views.AdministratorGroupsView.as_view(), name="admin-administrator-groups"),
    re_path(rf"^admin/administrators/(?P<accountId>{ID})/status$", views.AdministratorStatusView.as_view(), name="admin-administrator-status"),
    re_path(rf"^admin/students/(?P<personId>{ID})/curriculum-assignment$", views.StudentCurriculumAssignView.as_view(),
            name="admin-student-curriculum-assign"),
    re_path(rf"^admin/{PEOPLE}$", views.PeopleView.as_view(), name="admin-people"),
    re_path(rf"^admin/{PEOPLE}/(?P<personId>{ID})/status$", views.PersonStatusView.as_view(), name="admin-person-status"),
    re_path(rf"^admin/{PEOPLE}/(?P<personId>{ID})/password$", views.PersonPasswordView.as_view(), name="admin-person-password"),
    re_path(rf"^admin/{PEOPLE}/(?P<personId>{ID})$", views.PersonView.as_view(), name="admin-person"),
]
