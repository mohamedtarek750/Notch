"""Derived, never stored: availability and the late window of an activity at a given moment.

Increment 1 has no submissions or attempts yet, so nothing here claims a student's progress.
`closes_at` is the last accepted moment; when it is later than `due_at`, late work is accepted until
then and marked late (no automatic penalty). A null `closes_at` closes at `due_at`.
"""

from apps.learning.dashboard import CAIRO, WEEK_START

TIMEZONE = "Africa/Cairo"
assert str(CAIRO) == TIMEZONE
# Python weekday (Monday 0) of the first day of the academic week: Saturday.
WEEK_START_DAY = WEEK_START
WEEKDAY_NAMES = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")


def closes(activity):
    return activity.closes_at or activity.due_at


def availability(activity, now):
    """upcoming | open | late | closed, from the activity's own dates."""
    if activity.opens_at and now < activity.opens_at:
        return "upcoming"
    end = closes(activity)
    if end is not None and now >= end:
        return "closed"
    if activity.due_at is not None and now >= activity.due_at:
        return "late"
    return "open"


def late_until(activity):
    """The end of the late window, or None when late work is not accepted."""
    if activity.due_at and activity.closes_at and activity.closes_at > activity.due_at:
        return activity.closes_at
    return None


def iso(value):
    return value.isoformat().replace("+00:00", "Z") if value else None


def bilingual(row, field):
    return {"ar": getattr(row, f"{field}_ar"), "en": getattr(row, f"{field}_en")}


def instructor_view(row):
    return {
        "id": str(row.id), "course_id": row.course_id, "kind": row.kind, "exam_type": row.exam_type,
        "delivery": row.delivery, "title": bilingual(row, "title"), "instructions": bilingual(row, "instructions"),
        "status": row.status, "published_at": iso(row.published_at),
        "opens_at": iso(row.opens_at), "due_at": iso(row.due_at), "closes_at": iso(row.closes_at),
        "time_limit_minutes": row.time_limit_minutes, "attempt_limit": row.attempt_limit,
        "navigation": row.navigation, "allow_resubmission": row.allow_resubmission,
        "assistance_mode": row.assistance_mode, "assistance_scope": row.assistance_scope,
        "approved_resources": row.approved_resources, "answer_release": row.answer_release,
        "session_key": row.session_key, "policy_version": row.policy_version,
        "created_at": iso(row.created_at), "updated_at": iso(row.updated_at),
    }


def student_view(row, now, *, detail=False):
    """What an enrolled student may see of a published activity. Drafts never reach this."""
    view = {
        "id": str(row.id), "course_id": row.course_id, "kind": row.kind, "exam_type": row.exam_type,
        "delivery": row.delivery, "title": bilingual(row, "title"),
        "opens_at": iso(row.opens_at), "due_at": iso(row.due_at), "closes_at": iso(closes(row)),
        "availability": availability(row, now), "late_until": iso(late_until(row)),
        "time_limit_minutes": row.time_limit_minutes, "attempt_limit": row.attempt_limit,
        "assistance_mode": row.assistance_mode,
    }
    if detail:
        view |= {
            "instructions": bilingual(row, "instructions"), "navigation": row.navigation,
            "allow_resubmission": row.allow_resubmission, "approved_resources": row.approved_resources,
            "session_key": row.session_key,
        }
    return view
