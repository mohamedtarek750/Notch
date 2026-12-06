"""Student course cards over existing enrollment, term and learning authorities.

No inferred semester, completion or academic grades. The resume field is a saved learning
position (Phase 6), validated against the current published release; it is never inferred. This endpoint
does not alter the catalog, which remains available for authorized Roadmap reads.
"""
from django.utils import timezone
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.models import Account
from apps.administration.terms import course_terms, current_term, term_payload
from apps.core.middleware import tenant_context
from apps.courses.curriculum_views import IsActiveStudent
from apps.learning.continuity import resume_for
from apps.learning.dashboard import course_rows, enrolled_learners, overall_summary
from apps.learning.lectures import lecture_concepts
from apps.learning.models import InteractionEvent
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository


def current_course_ids(enrolled, terms, term_id):
    return sorted(cid for cid in enrolled if term_id is not None
                  and terms.get(cid, {}).get("id") == term_id)


class StudentCoursesView(AccountAPIView):
    permission_classes = [*AccountAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        with tenant_context():
            term = term_payload(current_term())
            enrolled = set(RefCourseAccess.objects.filter(
                user_id=request.user.ref_user_id, access_role="student", active=True,
            ).values_list("course_id", flat=True))
            terms = course_terms(enrolled)
            ids = current_course_ids(enrolled, terms, term["id"] if term else None)
            repo = RecordRepository()
            courses = {cid: repo.get_course(cid) for cid in ids}
            teaching = list(RefCourseAccess.objects.filter(
                course_id__in=ids, access_role="instructor", active=True,
            ).values_list("course_id", "user_id"))
        instructors = {a.ref_user_id: {"en": a.display_name_en, "ar": a.display_name_ar}
                       for a in Account.objects.filter(ref_user_id__in=[uid for _, uid in teaching], is_active=True)}
        learners = [learner for learner in enrolled_learners(request.user) if learner.course_id in ids]
        rows = {row["course_id"]: row for row in course_rows(learners, timezone.now())}
        items = []
        for cid in ids:
            course = courses[cid]
            if course is None:
                continue
            row = rows.get(cid)
            graph = row["graph"] if row else None
            sessions = lecture_concepts(list(graph.concepts.values()), row["pages"]) if graph else []
            latest = InteractionEvent.objects.filter(learner=row["learner"], course_id=cid,
                event_type__in=("answer_submitted", "hint_requested", "explanation_shown"),
                objective_id__in=list(graph.objective_of.values()),
            ).order_by("-received_at", "-event_id").first() if graph else None
            recent = next((s for s in sessions if latest and any(
                graph.objective_of[c] == latest.objective_id for c in s["concept_ids"])), None)
            items.append({"id": cid, "code": course.data.code or cid,
                "title": {"en": course.data.title.en, "ar": course.data.title.ar}, "term": terms[cid],
                "instructors": [instructors[uid] for course_id, uid in teaching if course_id == cid and uid in instructors],
                "published_sessions": len(sessions), "summary": overall_summary([row] if row else []),
                "recent_session": {"key": recent["key"], "title": recent["title"], "at": latest.received_at.isoformat()} if recent else None,
                "resume": resume_for(row["learner"], cid, graph, row["pages"]) if row else None})
        items.sort(key=lambda item: (item["title"]["en"].casefold(), item["id"]))
        return Response({"term": term, "items": items})
