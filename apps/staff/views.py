import uuid

from django.http import Http404
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView, validated
from apps.accounts.services import course_access

from . import (
    advisor,
    bank,
    bank_catalog,
    bank_runs,
    dashboard,
    labs,
    lecture_detail,
    ordering,
    publishing,
    services,
    uploads,
)
from .models import Announcement, CourseSetting
from .pagination import paginate
from .pdf_response import original_pdf_response
from .serializers import (
    AdvisorNoteRequest,
    AnnouncementRequest,
    BankDraftQuery,
    BankDraftRequest,
    BankReviewRequest,
    BankRunAction,
    BankRunRequest,
    CourseSettingsRequest,
    ExamStyleRequest,
    InterventionRequest,
    LabSettingsRequest,
    LectureNumberRequest,
    MaterialUploadRequest,
    OverrideRequest,
    PageReviewRequest,
)


class StaffScope(BasePermission):
    def has_permission(self, request, view):
        if any("\x00" in value or len(value) > 160 for value in view.kwargs.values()):
            raise Http404
        if "courseId" in view.kwargs:
            if request.method in {"GET", "HEAD"} and getattr(
                view, "course_member_reads", False
            ):
                course_access(request.user, view.kwargs["courseId"])
                return True
            services.require_course(
                request.user,
                view.kwargs["courseId"],
                publish=request.method not in {"GET", "HEAD", "OPTIONS"}
                and not getattr(view, "material_upload", False),
                review=getattr(view, "review_required", False)
                or (
                    request.method not in {"GET", "HEAD", "OPTIONS"}
                    and getattr(view, "material_upload", False)
                ),
            )
        elif "studentId" in view.kwargs:
            services.require_assigned(request.user, view.kwargs["studentId"])
        else:
            services.assigned_students(request.user)
        return True


class StaffView(AccountAPIView):
    permission_classes = [*AccountAPIView.permission_classes, StaffScope]


class DashboardView(StaffView):
    def get(self, request, courseId):
        return Response(dashboard.instructor_dashboard(request.user, courseId))


class ConceptDetailView(StaffView):
    def get(self, request, courseId, objectiveId):
        return Response(dashboard.concept_detail(request.user, courseId, objectiveId))


class MaterialPublishView(AccountAPIView):
    def post(self, request, materialId):
        if "\x00" in materialId or len(materialId) > 160:
            raise Http404
        return Response(publishing.publish_material(request.user, materialId))


class QuestionBankView(StaffView):
    def get(self, request, courseId):
        return Response(bank_catalog.summary(request.user, courseId))


class QuestionBankRepositoryView(StaffView):
    review_required = True

    def get(self, request, courseId):
        return Response(bank_catalog.repository(request.user, courseId, request.query_params))


class QuestionBankExamStyleView(StaffView):
    material_upload = True
    review_required = True

    def put(self, request, courseId):
        return Response(bank.save_exam_style(request.user, courseId, validated(ExamStyleRequest, request)))


class LabSettingsView(StaffView):
    """D-LS4: which developer-built labs the instructor enabled for each published concept.

    Enabling a lab is a review decision, like the exam style: course reviewers may save it without publish rights.
    """

    material_upload = True
    review_required = True

    def get(self, request, courseId):
        return Response(labs.lab_settings(request.user, courseId))

    def put(self, request, courseId):
        return Response(labs.save_lab_settings(request.user, courseId, validated(LabSettingsRequest, request)))


class QuestionBankOptionsView(StaffView):
    review_required = True

    def get(self, request, courseId):
        return Response(bank_runs.options(request.user, courseId))


class QuestionBankRunView(StaffView):
    material_upload = True
    review_required = True

    def get(self, request, courseId):
        return Response(bank_runs.progress(request.user, courseId))

    def post(self, request, courseId):
        return Response(bank_runs.start(request.user, courseId, validated(BankRunRequest, request)), status=202)

    def patch(self, request, courseId):
        return Response(bank_runs.act(request.user, courseId, validated(BankRunAction, request)), status=202)


class QuestionDraftsView(StaffView):
    material_upload = True  # Drafting requires can_review (D37).
    review_required = True

    def get(self, request, courseId):
        query = BankDraftQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        status = query.validated_data.get("status")
        rows = bank.list_drafts(request.user, courseId, status)
        page, cursor = paginate(
            rows,
            {
                key: value
                for key, value in query.validated_data.items()
                if key != "status"
            },
            scope=f"question-drafts:{courseId}:{status or 'all'}",
            key=lambda row: row["id"],
        )
        return Response({"items": page, "next_cursor": cursor})

    def post(self, request, courseId):
        from rest_framework.exceptions import ValidationError

        key = request.headers.get("Idempotency-Key")
        if key is not None and (not 8 <= len(key) <= 100 or "\x00" in key):
            raise ValidationError({"Idempotency-Key": ["Invalid idempotency key."]})
        return Response(
            bank.start_drafts(
                request.user, courseId, validated(BankDraftRequest, request), key
            ),
            status=202,
        )


class QuestionReviewView(StaffView):
    material_upload = True  # Draft review also requires can_review (D37).

    def post(self, request, courseId):
        return Response(
            bank.review_drafts(
                request.user, courseId, validated(BankReviewRequest, request)
            )
        )


class CourseSettingsView(StaffView):
    def get(self, request, courseId):
        row = CourseSetting.objects.filter(course_id=courseId).first()
        return Response(
            {"tutor_strictness": row.tutor_strictness if row else "hints-then-answer"}
        )

    def put(self, request, courseId):
        return Response(
            services.save_settings(
                request.user, courseId, validated(CourseSettingsRequest, request)
            )
        )


class AnnouncementsView(StaffView):
    course_member_reads = True

    def get(self, request, courseId):
        rows = list(
            Announcement.objects.filter(course_id=courseId).order_by(
                "-created_at", "-id"
            )
        )
        page, cursor = paginate(
            rows,
            request.query_params,
            scope="announcements:" + courseId,
            key=lambda row: str(row.pk),
        )
        return Response(
            {
                "items": [
                    {
                        "id": str(row.pk),
                        "title": {"ar": row.title_ar, "en": row.title_en},
                        "body": {"ar": row.body_ar, "en": row.body_en},
                        "created_at": row.created_at,
                    }
                    for row in page
                ],
                "next_cursor": cursor,
            }
        )

    def post(self, request, courseId):
        services.create_content(
            request.user, courseId, validated(AnnouncementRequest, request)
        )
        return Response(status=201)


class InterventionsView(StaffView):
    def post(self, request, courseId):
        services.create_content(
            request.user,
            courseId,
            validated(InterventionRequest, request),
            intervention=True,
        )
        return Response(status=201)


class OverridesView(StaffView):
    def post(self, request, courseId):
        return Response(
            services.create_override(
                request.user, courseId, validated(OverrideRequest, request)
            ),
            status=201,
        )


class OverrideView(StaffView):
    def delete(self, request, courseId, overrideId):
        try:
            key = uuid.UUID(overrideId)
        except ValueError:
            raise Http404 from None
        services.undo_override(request.user, courseId, key)
        return Response(status=204)


class AdvisorNotesView(StaffView):
    def post(self, request, studentId):
        services.create_note(
            request.user, studentId, validated(AdvisorNoteRequest, request)
        )
        return Response(status=201)


class AdvisorCaseloadView(StaffView):
    def get(self, request):
        rows = advisor.caseload(request.user)
        page, cursor = paginate(
            rows,
            request.query_params,
            scope="caseload:" + str(request.user.pk),
            key=lambda row: row["student_id"],
        )
        return Response({"students": page, "next_cursor": cursor})


class AdvisorStudentView(StaffView):
    def get(self, request, studentId):
        return Response(advisor.assigned_projection(request.user, studentId))


class MaterialsView(StaffView):
    material_upload = True
    parser_classes = [MultiPartParser]

    def get(self, request, courseId):
        rows = uploads.list_materials(courseId)
        page, cursor = paginate(
            rows,
            request.query_params,
            scope="materials:" + courseId,
            key=lambda row: row["upload_id"] or "legacy:" + row["id"],
        )
        access = course_access(request.user, courseId, "instructor")
        checked = {}
        return Response(
            {
                "items": [
                    uploads.serialize_material(
                        row, include_source=access.can_review, checked=checked
                    )
                    for row in page
                ],
                "next_cursor": cursor,
            }
        )

    def post(self, request, courseId):
        return Response(
            uploads.serialize_material(
                uploads.create_upload(
                    request.user, courseId, validated(MaterialUploadRequest, request)
                )
            ),
            status=201,
        )


class MaterialView(StaffView):
    material_upload = True  # D46: numbering needs can_review, not can_publish.

    def get(self, request, courseId, materialId):
        return Response(lecture_detail.get_lecture(request.user, courseId, materialId))

    def patch(self, request, courseId, materialId):
        data = validated(LectureNumberRequest, request)
        return Response(
            ordering.set_lecture_number(
                request.user, courseId, materialId, data["lecture_number"]
            )
        )


class MaterialSourceView(StaffView):
    review_required = True

    def get(self, request, courseId, materialId):
        upload_id = uploads.material_source_upload(courseId, materialId)
        return original_pdf_response(upload_id, request.headers.get("Range"))

    def head(self, request, courseId, materialId):
        response = self.get(request, courseId, materialId)
        if response.streaming:
            response.streaming_content = ()
        return response


class EvidencePageReviewView(StaffView):
    material_upload = (
        True  # This mutation requires can_review, independently of can_publish.
    )

    def post(self, request, courseId, materialId, pageId):
        services.review_evidence_page(
            request.user,
            courseId,
            materialId,
            pageId,
            validated(PageReviewRequest, request),
        )
        return Response(status=200)
