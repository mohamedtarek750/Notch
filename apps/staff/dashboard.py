"""Read-only instructor projections over the current course roster and L2 learning."""

from collections import Counter
from datetime import timedelta

from django.db.models import Q, Sum
from django.http import Http404
from django.utils import timezone

from apps.accounts.models import Learner
from apps.learning.api import latest_published_release
from apps.learning.models import InteractionEvent, ScopeMissCounter
from apps.reference.models import RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

from .advisor import course_projection
from .domain import risk_summary
from .services import active_students, require_course

STATUSES = ("unassessed", "developing", "secure")


def course_context(account, course_id):
    # A stale instructor course-access row must never elevate an advisor.
    if not RefMembership.objects.filter(
        user_id=account.ref_user_id, active=True, role="instructor"
    ).exists():
        raise Http404
    require_course(account, course_id)
    roster = RefCourseAccess.objects.filter(
        course_id=course_id,
        active=True,
        access_role="student",
        user_id__in=active_students(),
    ).values("user_id")
    students = list(RefUser.objects.filter(id__in=roster).order_by("id"))
    repo = RecordRepository()
    release = latest_published_release(repo, course_id)
    concepts = {node.id for node in release.data.graph.concepts} if release else set()
    objectives = sorted(
        (
            row
            for row in repo.list_objectives(course_id)
            if row.data.conceptId in concepts
        ),
        key=lambda row: row.data.objectiveId,
    )
    return repo, release, students, objectives


def projections(students, course_id):
    return [
        (student, *course_projection(student.id, course_id)) for student in students
    ]


def aggregate(objective_id, rows):
    states = [
        next((row for row in objectives if row["objective_id"] == objective_id), None)
        for _, objectives, _ in rows
    ]
    counts = Counter(state["status"] if state else "unassessed" for state in states)
    return {
        "mean_mastery": (
            sum(state["p_mastery"] if state else 0.2 for state in states) / len(states)
            if states
            else 0
        ),
        "bands": {status: counts[status] for status in STATUSES},
    }


def scope_misses(course_id, now):
    """D43(4)/D44(5): refused tutor questions as counts only, in total and by reason."""
    since = now.date() - timedelta(days=6)
    rows = ScopeMissCounter.objects.filter(course_id=course_id)
    totals = rows.aggregate(total=Sum("count"), last_7_days=Sum("count", filter=Q(day__gte=since)))
    by_reason = dict.fromkeys(ScopeMissCounter.REASONS, 0)
    by_reason.update(rows.values_list("reason").annotate(n=Sum("count")).values_list("reason", "n"))
    return {**{key: value or 0 for key, value in totals.items()}, "by_reason": by_reason}


def instructor_dashboard(account, course_id):
    _, _, students, objectives = course_context(account, course_id)
    rows = projections(students, course_id)
    now = timezone.now()
    at_risk = []
    for student, states, last_active in rows:
        summary = risk_summary([states], last_active, now)
        if summary["risk"] == "at_risk":
            at_risk.append(
                {
                    "student_id": student.id,
                    "name": {
                        locale: student.name.get(locale, "") for locale in ("ar", "en")
                    },
                    "reason_code": summary["reason_code"],
                }
            )
    return {
        "course_id": course_id,
        "students": len(students),
        "objectives": [
            {
                "objective_id": objective.data.objectiveId,
                "title": {"ar": objective.data.title.ar, "en": objective.data.title.en},
                **aggregate(objective.data.objectiveId, rows),
            }
            for objective in objectives
        ],
        "at_risk": at_risk,
        "scope_misses": scope_misses(course_id, now),
    }


def common_wrong_options(students, course_id, objective_id):
    learners = Learner.objects.filter(
        account__ref_user_id__in=[student.id for student in students],
        account__is_active=True,
        course_id=course_id,
        status="active",
    )
    events = (
        InteractionEvent.objects.filter(
            learner__in=learners,
            course_id=course_id,
            objective_id=objective_id,
            event_type="answer_submitted",
            is_correct=False,
        )
        .exclude(payload__context="posttest")
        .select_related("delivery")
    )
    counts = Counter()
    for event in events:
        option = event.payload.get("selected_option_id")
        if (
            not event.payload.get("unknown")
            and isinstance(option, str)
            and event.delivery
            and option in (event.delivery.choice_ids or [])
        ):
            counts[(event.delivery.item_id, option)] += 1
    return [
        {"item_id": item_id, "option_id": option_id, "count": count}
        for (item_id, option_id), count in sorted(
            counts.items(), key=lambda pair: (-pair[1], pair[0])
        )
    ]


def concept_detail(account, course_id, objective_id):
    repo, release, students, objectives = course_context(account, course_id)
    objective = next(
        (row for row in objectives if row.data.objectiveId == objective_id), None
    )
    if objective is None:
        raise Http404
    objective_of = {row.data.conceptId: row.data.objectiveId for row in objectives}
    prerequisites = sorted(
        {
            objective_of[edge.from_]
            for edge in release.data.graph.edges
            if edge.type == "prerequisite"
            and edge.to == objective.data.conceptId
            and edge.from_ in objective_of
        }
    )
    measurable = any(
        item.data.objectiveId == objective_id and item.data.approved
        for item in repo.list_items(course_id)
    )
    return {
        "objective": {
            "id": objective_id,
            "course_id": course_id,
            "title": {"ar": objective.data.title.ar, "en": objective.data.title.en},
            "prerequisite_ids": prerequisites,
            "measurable": measurable,
        },
        "bands": aggregate(objective_id, projections(students, course_id))["bands"],
        "common_wrong_options": common_wrong_options(students, course_id, objective_id),
    }
