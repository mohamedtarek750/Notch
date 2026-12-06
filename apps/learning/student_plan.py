"""Learner-owned weekly practice recommendations; academic activities remain instructor-owned."""

from datetime import timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

from django.db import transaction
from django.http import Http404

from apps.accounts.models import Learner
from apps.core.middleware import tenant_context
from apps.learning.api import latest_published_release, practice_items, seen_families
from apps.learning.learning_page import recommendation_for_course
from apps.learning.models import AdaptivePlanItem
from apps.reference.records import RecordRepository

CAIRO = ZoneInfo("Africa/Cairo")
WEEK_START = 5


def week_start(moment):
    day = moment.astimezone(CAIRO).date()
    return day - timedelta(days=(day.weekday() - WEEK_START) % 7)


def _course_title(repo, course_id):
    course = repo.get_course(course_id)
    if course is None:
        return None
    return {"ar": course.data.title.ar, "en": course.data.title.en}


def _has_fresh_practice(learner, course_id, objective_id, repo):
    seen = seen_families(learner, course_id)
    return any(
        item.data.objectiveId == objective_id and (item.data.familyId or item.id) not in seen
        for item in practice_items(repo, course_id)
    )


def _render(item, course_title):
    return {
        "id": str(item.pk),
        "course_id": item.course_id,
        "course": {"id": item.course_id, "title": course_title},
        "objective_id": item.objective_id,
        "title": item.title,
        "activity": "practice",
        "reason_code": item.reason_code,
        "status": item.status,
        "week_start": item.week_start.isoformat(),
        "destination": {
            "type": "practice",
            "course_id": item.course_id,
            "objective_id": item.objective_id,
            "href": (
                f"/student/courses/{quote(item.course_id, safe='')}/practice"
                f"?objective={quote(item.objective_id, safe='')}"
            ),
        },
    }


def reconcile_weekly_item(learner, now):
    current_week = week_start(now)
    with transaction.atomic():
        locked_learner = Learner.objects.select_for_update().get(pk=learner.pk)
        AdaptivePlanItem.objects.filter(
            learner=locked_learner, status="active", week_start__lt=current_week,
        ).update(status="expired")
        existing = AdaptivePlanItem.objects.filter(
            learner=locked_learner, course_id=learner.course_id, week_start=current_week,
        ).exclude(status__in=("expired", "superseded")).first()

        with tenant_context():
            repo = RecordRepository()
            release = latest_published_release(repo, learner.course_id)
            course_title = _course_title(repo, learner.course_id)

            if release is None:
                if existing and existing.status == "active":
                    existing.status = "superseded"
                    existing.save(update_fields=["status"])
                return None
            if existing and existing.status == "active" and existing.release_id == release.id:
                return _render(existing, course_title)
            elif existing and existing.status == "active":
                existing.status = "superseded"
                existing.save(update_fields=["status"])

            try:
                recommendation = recommendation_for_course(locked_learner, learner.course_id)
            except Http404:
                return None
            if recommendation["activity"] != "practice" or not _has_fresh_practice(
                locked_learner, learner.course_id, recommendation["objective_id"], repo,
            ):
                return None
            item = AdaptivePlanItem.objects.create(
                learner=locked_learner,
                course_id=learner.course_id,
                release_id=release.id,
                objective_id=recommendation["objective_id"],
                title=recommendation["label"],
                reason_code=recommendation["reason_code"],
                week_start=current_week,
            )
            return _render(item, course_title)


def reconcile_weekly_items(learners, now):
    items = [
        item
        for learner in sorted(learners, key=lambda row: row.course_id)
        if (item := reconcile_weekly_item(learner, now)) is not None
    ]
    return items
