"""Assigned-student projections over T-06a tables; no learner identity leaves here."""

from collections import defaultdict
from datetime import datetime
from datetime import timezone as datetime_timezone

from django.utils import timezone

from apps.accounts.models import Learner
from apps.learning.api import attempts_for, latest_published_release, path_data
from apps.learning.models import InteractionEvent
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository

from .domain import risk_summary
from .models import AdvisorNote
from .services import assigned_students, require_assigned


def diagnosis_episode_counts(learner, course_id):
    """D32: repeated outcomes for the same episode count once, per objective."""
    episodes = defaultdict(set)
    for objective_id, payload in InteractionEvent.objects.filter(
        learner=learner,
        course_id=course_id,
        event_type="diagnosis_outcome",
    ).values_list("objective_id", "payload"):
        episode_id = payload.get("episode_id")
        if objective_id and isinstance(episode_id, str) and episode_id:
            episodes[objective_id].add(episode_id)
    return {objective_id: len(ids) for objective_id, ids in episodes.items()}


def course_projection(student_id, course_id):
    repo = RecordRepository()
    learner = Learner.objects.filter(
        account__ref_user_id=student_id,
        account__is_active=True,
        course_id=course_id,
        status="active",
    ).first()
    attempts, episodes, last_active = [], {}, None
    if learner:
        attempts = attempts_for(learner, course_id)
        episodes = diagnosis_episode_counts(learner, course_id)
        last_active = max((attempt.occurred_at for attempt in attempts), default=None)
    if latest_published_release(repo, course_id) is None:
        return [], last_active
    route, objectives, states = path_data(repo, course_id, learner)
    measurable = {
        node["objective_id"] for node in route["nodes"] if node["objective_id"]
    }
    rows = []
    for objective in sorted(objectives, key=lambda row: row.id):
        objective_id = objective.data.objectiveId
        if objective_id not in measurable:
            continue
        state = states[objective_id]
        families = {}
        for attempt in attempts:
            if (
                attempt.objective_id == objective_id
                and not attempt.assisted
                and isinstance(attempt.is_correct, bool)
            ):
                families.setdefault(attempt.family_id, attempt)
        rows.append(
            {
                "objective_id": objective_id,
                "label": {"ar": objective.data.title.ar, "en": objective.data.title.en},
                "p_mastery": state["bkt_probability"],
                "status": state["status"],
                "independent_misses": sum(
                    not attempt.is_correct for attempt in families.values()
                ),
                "episodes": episodes.get(objective_id, 0),
            }
        )
    return rows, last_active


def student_projection(student, now):
    course_ids = (
        RefCourseAccess.objects.filter(
            user_id=student.id, active=True, access_role="student"
        )
        .order_by("course_id")
        .values_list("course_id", flat=True)
    )
    from apps.administration.terms import course_terms

    course_ids = list(course_ids)
    terms = course_terms(course_ids)
    courses = []
    activity = []
    for course_id in course_ids:
        objectives, last_active = course_projection(student.id, course_id)
        courses.append({"course_id": course_id, "objectives": objectives, "term": terms.get(course_id)})
        if last_active:
            activity.append(last_active)
    last_active = max(activity, default=None)
    summary = risk_summary(
        [course["objectives"] for course in courses], last_active, now
    )
    return {
        "student_id": student.id,
        "name": {locale: student.name.get(locale, "") for locale in ("ar", "en")},
        "last_active": last_active,
        **summary,
    }, courses


def caseload(account):
    now = timezone.now()
    rows = [
        student_projection(student, now)[0] for student in assigned_students(account)
    ]
    rank = {"at_risk": 0, "watch": 1, "none": 2}
    oldest = datetime.min.replace(tzinfo=datetime_timezone.utc)
    return sorted(
        rows,
        key=lambda row: (
            rank[row["risk"]],
            row["last_active"] or oldest,
            row["student_id"],
        ),
    )


def own_notes(account, student_id, course_ids):
    return [
        {
            "note_id": str(note.pk),
            "course_id": note.course_id,
            "body": note.body,
            "created_at": note.created_at,
        }
        for note in AdvisorNote.objects.filter(
            author=account,
            student_id=student_id,
            course_id__in=course_ids,
        ).order_by("-created_at", "-id")
    ]


def assigned_projection(account, student_id):
    student = require_assigned(account, student_id)
    summary, courses = student_projection(student, timezone.now())
    summary.pop("reason_code")
    for course in courses:
        objectives = course["objectives"]
        course["readiness"] = (
            sum(row["status"] == "secure" for row in objectives) / len(objectives)
            if objectives
            else 0
        )
        course["objectives"] = [
            {key: row[key] for key in ("objective_id", "label", "p_mastery", "status")}
            for row in objectives
        ]
    return {
        **summary,
        "courses": courses,
        "notes": own_notes(
            account, student_id, [course["course_id"] for course in courses]
        ),
    }
