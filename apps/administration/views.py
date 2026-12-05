"""/api/v1/admin/... endpoints of the Admin Portal.

Session auth, CSRF on writes, the bounded JSON parser and the project error envelope come from
AccountAPIView. AdminCapability runs before any body is read: non-administrators get the generic
404, administrators without the view's capability get 403. Writes run inside the request
transaction (ATOMIC_REQUESTS) and every service call is atomic on its own as well.
"""

from django.http import HttpResponse
from rest_framework.response import Response
from rest_framework.views import set_rollback

from apps.accounts.api import AccountAPIView
from apps.courses.services import CatalogError

from . import queries, services, terms
from .permissions import AdminCapability, IsAdministrator
from .services import AdminError

ROLES = {"students": "student", "instructors": "instructor", "advisors": "advisor"}


class AdminAPIView(AccountAPIView):
    permission_classes = [*AccountAPIView.permission_classes, AdminCapability]

    def handle_exception(self, exc):
        if isinstance(exc, CatalogError):
            exc = AdminError(exc.status, exc.code, exc.message, exc.details)
        if isinstance(exc, AdminError):
            set_rollback()
            return Response({"error": {"code": exc.code, "message": exc.message, "details": exc.details}}, status=exc.status)
        return super().handle_exception(exc)

    @property
    def body(self) -> dict:
        data = self.request.data
        if not isinstance(data, dict):
            raise services.invalid("body", "invalid_type")
        return data


def _role(segment: str) -> str:
    role = ROLES.get(segment)
    if role is None:
        raise AdminError(404, "not_found", "Resource not found.")
    return role


def _bool(data: dict, key: str, default: bool = False) -> bool:
    value = data.get(key, default)
    if not isinstance(value, bool):
        raise services.invalid(key, "invalid")
    return value


class DashboardView(AdminAPIView):
    capability = "users_view"

    def get(self, request):
        return Response(queries.dashboard())


class PeopleView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "users_create"}

    def get(self, request, people):
        return Response(queries.list_people(_role(people), request.query_params))

    def post(self, request, people):
        role = _role(people)
        result = services.create_person(request.user, role, self.body)
        return Response({**result, "person": queries.person_detail(role, result["id"])}, status=201)


class PersonView(AdminAPIView):
    capabilities = {"GET": "users_view", "PATCH": "users_update"}

    def get(self, request, people, personId):
        return Response(queries.person_detail(_role(people), personId))

    def patch(self, request, people, personId):
        role = _role(people)
        services.update_person(request.user, role, personId, self.body)
        return Response(queries.person_detail(role, personId))


class PersonStatusView(AdminAPIView):
    capability = "users_deactivate"

    def post(self, request, people, personId):
        role = _role(people)
        services.set_person_active(request.user, role, personId, _bool(self.body, "active"))
        return Response(queries.person_detail(role, personId))


class PersonPasswordView(AdminAPIView):
    capability = "users_update"

    def post(self, request, people, personId):
        temporary = services.reset_password(request.user, _role(people), personId, self.body.get("password"))
        return Response({"temporary_password": temporary})


class EnrollmentsView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "enrollments_manage"}

    def get(self, request):
        return Response(queries.list_enrollments("student", request.query_params))

    def post(self, request):
        data = self.body
        ids = services._id_list(data.get("student_ids"), "student_ids"), services._id_list(data.get("course_ids"), "course_ids", maximum=50)
        return Response(services.enroll(request.user, *ids))


class EnrollmentsRemoveView(AdminAPIView):
    capability = "enrollments_manage"

    def post(self, request):
        data = self.body
        return Response(services.unenroll(request.user, services._id_list(data.get("student_ids"), "student_ids"),
                                          services._id_list(data.get("course_ids"), "course_ids", maximum=50)))


class TeachingView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "enrollments_manage", "PATCH": "enrollments_manage"}

    def get(self, request):
        return Response(queries.list_enrollments("instructor", request.query_params))

    def post(self, request):
        data = self.body
        return Response(services.assign_teaching(
            request.user, services._id_list(data.get("instructor_ids"), "instructor_ids", maximum=50),
            services._id_list(data.get("course_ids"), "course_ids", maximum=50),
            _bool(data, "can_review"), _bool(data, "can_publish"),
        ))

    def patch(self, request):
        data = self.body
        services.update_teaching(request.user, services._clean_text(data.get("instructor_id"), "instructor_id"),
                                 services._clean_text(data.get("course_id"), "course_id"),
                                 _bool(data, "can_review"), _bool(data, "can_publish"))
        return Response(status=204)


class TeachingRemoveView(AdminAPIView):
    capability = "enrollments_manage"

    def post(self, request):
        data = self.body
        return Response(services.remove_teaching(
            request.user, services._id_list(data.get("instructor_ids"), "instructor_ids", maximum=50),
            services._id_list(data.get("course_ids"), "course_ids", maximum=50),
        ))


class AdvisingView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "advisors_assign"}

    def get(self, request):
        return Response(queries.list_advising(request.query_params))

    def post(self, request):
        data = self.body
        return Response(services.assign_advisor(
            request.user, services._clean_text(data.get("advisor_id"), "advisor_id"),
            services._id_list(data.get("student_ids"), "student_ids"), replace_existing=_bool(data, "replace_existing"),
        ))


class AdvisingRemoveView(AdminAPIView):
    capability = "advisors_assign"

    def post(self, request):
        data = self.body
        return Response(services.remove_advisor(
            request.user, services._clean_text(data.get("advisor_id"), "advisor_id"),
            services._id_list(data.get("student_ids"), "student_ids"),
        ))


class StudentCurriculumAssignView(AdminAPIView):
    capability = "curriculum_manage"

    def post(self, request, personId):
        data = self.body
        version = data.get("version")
        if isinstance(version, bool) or not isinstance(version, int) or version < 1:
            raise services.invalid("version", "invalid")
        result = services.assign_curriculum(request.user, personId, services._clean_text(data.get("major_id"), "major_id"), version)
        return Response(result, status=201)


class CatalogView(AdminAPIView):
    capability = "users_view"

    def get(self, request):
        return Response(queries.catalog_tree())


class FacultiesView(AdminAPIView):
    capability = "courses_manage"

    def post(self, request):
        faculty_id = services.create_faculty(request.user, self.body)
        return Response({"id": faculty_id}, status=201)


class FacultyView(AdminAPIView):
    capability = "courses_manage"

    def patch(self, request, facultyId):
        services.update_faculty(request.user, facultyId, self.body)
        return Response(status=204)


class MajorsView(AdminAPIView):
    capability = "courses_manage"

    def post(self, request):
        major_id = services.create_major(request.user, self.body)
        return Response({"id": major_id}, status=201)


class MajorView(AdminAPIView):
    capability = "courses_manage"

    def patch(self, request, majorId):
        services.update_major(request.user, majorId, self.body)
        return Response(status=204)


class CoursesView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "courses_manage"}

    def get(self, request):
        return Response(queries.list_courses(request.query_params))

    def post(self, request):
        course_id = services.create_course(request.user, self.body)
        return Response(queries.course_detail(course_id), status=201)


class CourseView(AdminAPIView):
    capabilities = {"GET": "users_view", "PATCH": "courses_manage"}

    def get(self, request, courseId):
        return Response(queries.course_detail(courseId))

    def patch(self, request, courseId):
        services.update_course(request.user, courseId, self.body)
        return Response(queries.course_detail(courseId))


class TermsView(AdminAPIView):
    capabilities = {"GET": "users_view", "POST": "courses_manage"}

    def get(self, request):
        return Response(queries.list_terms())

    def post(self, request):
        return Response(queries.term_view(services.create_term(request.user, self.body)), status=201)


class TermView(AdminAPIView):
    capability = "courses_manage"

    def patch(self, request, termId):
        return Response(queries.term_view(services.update_term(request.user, termId, self.body)))


class TermCurrentView(AdminAPIView):
    capability = "courses_manage"

    def post(self, request, termId):
        return Response(queries.term_view(services.set_current_term(request.user, termId)))


class CurriculaOverviewView(AdminAPIView):
    capability = "curriculum_manage"

    def get(self, request):
        return Response(queries.curricula())


class ReportsView(AdminAPIView):
    capability = "reports_view"

    def get(self, request):
        return Response(queries.reports(request.query_params))


class ExportView(AdminAPIView):
    capability = "reports_view"

    def get(self, request, dataset):
        content = queries.export_csv(dataset)
        services.audit(request.user, "admin.export", "settings", f"export.{dataset}")
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="notch-{dataset}.csv"'
        response["Cache-Control"] = "no-store"
        return response


class ActivityView(AdminAPIView):
    capability = "audit_view"

    def get(self, request):
        return Response(queries.list_activity(request.query_params))


class SettingsView(AdminAPIView):
    capabilities = {"GET": "users_view", "PUT": "settings_manage"}

    def get(self, request):
        return Response(queries.settings_view())

    def put(self, request):
        services.update_settings(request.user, self.body)
        return Response(queries.settings_view())


class SettingsAnyAdmin(AdminAPIView):
    """Endpoints every administrator may use on their own account, whatever their groups."""

    permission_classes = [*AccountAPIView.permission_classes, IsAdministrator]


class OwnPasswordView(SettingsAnyAdmin):
    def post(self, request):
        data = self.body
        services.change_own_password(request.user, data.get("current_password"), data.get("new_password"))
        return Response(status=204)


class PublicSettingsView(SettingsAnyAdmin):
    def get(self, request):
        view = queries.settings_view()
        return Response({key: view[key] for key in ("name_en", "name_ar", "default_language", "current_term")})


class AdministratorsView(AdminAPIView):
    capability = "permissions_manage"

    def get(self, request):
        return Response({"administrators": queries.list_administrators(), **queries.permission_catalog()})

    def post(self, request):
        return Response(services.create_administrator(request.user, self.body), status=201)


class AdministratorGroupsView(AdminAPIView):
    capability = "permissions_manage"

    def put(self, request, accountId):
        services.set_administrator_groups(request.user, accountId, self.body.get("groups"))
        return Response(status=204)


class AdministratorStatusView(AdminAPIView):
    capability = "permissions_manage"

    def post(self, request, accountId):
        services.set_administrator_active(request.user, accountId, _bool(self.body, "active"))
        return Response(status=204)


class CurrentTermView(AccountAPIView):
    """GET /academic-terms/current: the platform's current term, read-only, for every signed-in user.

    All four portals show this in their top bar. Only administrators with courses_manage change it
    (POST /admin/terms/<id>/current)."""

    def get(self, request):
        return Response({"term": terms.term_payload(terms.current_term())})
