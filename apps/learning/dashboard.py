"""Student Dashboard, Learning Analytics: read-only views over the signed-in student's own evidence.

Nothing here is a new mastery method. Bands come from `derive_objective` and `evidence_band` (D43),
the same calls the learning page makes. History replays them at each week's end over the answers
recorded by then; the scope is the concepts of each course's current published release. Activity is
counted interactions and active days per Cairo day, never durations (D9).
"""

from collections import Counter, defaultdict
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response

from apps.accounts.api import AccountAPIView
from apps.accounts.models import Learner
from apps.core.middleware import tenant_context
from apps.courses.curriculum_views import IsActiveStudent
from apps.learning.api import attempts_for, bilingual, latest_published_release, parse
from apps.learning.domain.evidence import evidence_band
from apps.learning.domain.mastery import derive_objective
from apps.learning.learning_page import ClosedRequest, CourseGraph
from apps.learning.lectures import lecture_concepts, lecture_pages
from apps.learning.models import InteractionEvent
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository

CAIRO = ZoneInfo("Africa/Cairo")
BANDS = ("mastered", "developing", "insufficient_evidence", "not_assessed")
ACTIVITY_EVENTS = {"answer_submitted": "answers", "hint_requested": "hints", "explanation_shown": "explanations"}
STREAK_EVENTS = frozenset(ACTIVITY_EVENTS)
MAX_WEEKS = 26
FOCUS_LIMIT = 3
# The academic week starts on Saturday (date.weekday(): Monday 0 ... Saturday 5).
WEEK_START = 5


class DashboardQuery(ClosedRequest):
    course_id = serializers.CharField(max_length=160, required=False)
    weeks = serializers.IntegerField(min_value=1, max_value=MAX_WEEKS, required=False, default=8)


def empty_bands():
    return dict.fromkeys(BANDS, 0)


def enrolled_learners(user, course_id=None):
    """Active learners of the user's active student enrollments, optionally one course (404 if not enrolled)."""
    learners = Learner.objects.filter(account=user, status="active")
    if course_id is not None:
        learners = learners.filter(course_id=course_id)
    with tenant_context():
        allowed = set(RefCourseAccess.objects.filter(
            user_id=user.ref_user_id, access_role="student", active=True,
            course_id__in=[learner.course_id for learner in learners],
        ).values_list("course_id", flat=True))
    result = sorted((learner for learner in learners if learner.course_id in allowed), key=lambda learner: learner.course_id)
    if course_id is not None and not result:
        raise Http404
    return result


def course_rows(learners, now):
    """Per course: title, and for a published course its graph with mastery now and the attempts it used."""
    rows = []
    with tenant_context():
        repo = RecordRepository()
        loaded = []
        for learner in learners:
            course = repo.get_course(learner.course_id)
            release = latest_published_release(repo, learner.course_id)
            objectives = repo.list_objectives(learner.course_id) if release else []
            pages = lecture_pages(learner.course_id) if release else {}
            loaded.append((learner, course, release, objectives, pages))
    for learner, course, release, objectives, pages in loaded:
        attempts = attempts_for(learner, learner.course_id) if release else []
        rows.append({
            "learner": learner,
            "course_id": learner.course_id,
            "title": bilingual(course.data.title) if course else {"ar": learner.course_id, "en": learner.course_id},
            "graph": CourseGraph(release, objectives, attempts, now) if release else None,
            "attempts": attempts,
            "pages": pages,
        })
    return rows


def course_header(row):
    graph = row["graph"]
    return {"course_id": row["course_id"], "title": row["title"], "published": graph is not None,
            "release_id": graph.release_id if graph else None}


def overall_summary(rows):
    seen = set()
    mastery_values = []
    mastered = 0
    total = 0
    for row in rows:
        graph = row["graph"]
        if graph is None:
            continue
        for concept_id in graph.concepts:
            key = (row["course_id"], concept_id)
            if key in seen:
                continue
            seen.add(key)
            state = graph.state(concept_id)
            total += 1
            if state["evidence_band"] != "not_assessed":
                mastery_values.append(state["p_mastery"])
            if state["evidence_band"] == "mastered":
                mastered += 1
    assessed = len(mastery_values)
    return {
        "mastery": {
            "value": sum(mastery_values) / assessed if assessed else None,
            "assessed_concepts": assessed,
        },
        "mastered_concepts": mastered,
        "coverage": {
            "assessed": assessed,
            "total": total,
            "ratio": assessed / total if total else None,
        },
    }


def cairo_day(moment):
    return moment.astimezone(CAIRO).date()


def streak_length(active_days, today):
    """Count consecutive Cairo dates ending today or yesterday."""
    days = set(active_days)
    cursor = today if today in days else today - timedelta(days=1)
    length = 0
    while cursor in days:
        length += 1
        cursor -= timedelta(days=1)
    return length


def week_starts(now, weeks):
    """Saturdays (Cairo) that start the last `weeks` weeks, oldest first; the last is the current week."""
    today = cairo_day(now)
    current = today - timedelta(days=(today.weekday() - WEEK_START) % 7)
    return [current - timedelta(weeks=n) for n in range(weeks - 1, -1, -1)]


def week_end(start, now):
    """The instant a week ends: next Saturday 00:00 Cairo, or now for the current week."""
    end = datetime.combine(start + timedelta(days=7), time.min, tzinfo=CAIRO)
    return min(end, now)


class LearningHistoryView(AccountAPIView):
    """GET /me/learning/history: band distribution at the end of each week, replayed with the approved method."""

    permission_classes = [*AccountAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        query = parse(DashboardQuery, request.query_params.dict())
        now = timezone.now()
        rows = course_rows(enrolled_learners(request.user, query.get("course_id")), now)
        starts = week_starts(now, query["weeks"])
        weeks = [{"week_start": start.isoformat(), "bands": empty_bands(), "total": 0} for start in starts]
        for row in rows:
            graph = row["graph"]
            if graph is None:
                continue
            by_objective = defaultdict(list)
            for attempt in row["attempts"]:
                by_objective[attempt.objective_id].append(attempt)
            for week, start in zip(weeks, starts):
                end = week_end(start, now)
                for objective in graph.objective_of.values():
                    known = [a for a in by_objective.get(objective, ()) if a.occurred_at < end]
                    mastery = derive_objective(known, objective, end)
                    week["bands"][evidence_band(mastery["independent_families"], mastery["status"])] += 1
                    week["total"] += 1
        assessed_weeks = sum(1 for week in weeks if week["total"] - week["bands"]["not_assessed"] > 0)
        return Response({
            "timezone": "Africa/Cairo",
            "scope": "current_published_release",
            "courses": [course_header(row) for row in rows],
            "weeks": weeks,
            "insufficient_history": assessed_weeks < 2,
        })


class LearningActivityView(AccountAPIView):
    """GET /me/learning/activity: interactions and active days per Cairo day. No durations (D9)."""

    permission_classes = [*AccountAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        query = parse(DashboardQuery, request.query_params.dict())
        now = timezone.now()
        learners = enrolled_learners(request.user, query.get("course_id"))
        starts = week_starts(now, query["weeks"])
        since = datetime.combine(starts[0], time.min, tzinfo=CAIRO)
        counted = (
            InteractionEvent.objects.filter(learner__in=learners, event_type__in=list(ACTIVITY_EVENTS), received_at__gte=since)
            .annotate(day=TruncDate("received_at", tzinfo=CAIRO))
            .values("day", "event_type").annotate(n=Count("event_id"))
        )
        per_day = defaultdict(Counter)
        for row in counted:
            per_day[row["day"]][ACTIVITY_EVENTS[row["event_type"]]] += row["n"]
        days, weeks = [], []
        for start in starts:
            week = {"week_start": start.isoformat(), "active_days": 0, **dict.fromkeys(ACTIVITY_EVENTS.values(), 0)}
            for offset in range(7):
                day = start + timedelta(days=offset)
                if day > cairo_day(now):
                    break
                counts = {name: per_day[day][name] for name in ACTIVITY_EVENTS.values()}
                total = sum(counts.values())
                days.append({"date": day.isoformat(), **counts, "total": total})
                week["active_days"] += total > 0
                for name, value in counts.items():
                    week[name] += value
            weeks.append(week)
        qualifying_days = set(
            InteractionEvent.objects.filter(
                learner__in=learners,
                event_type__in=STREAK_EVENTS,
                received_at__lte=now,
            ).annotate(day=TruncDate("received_at", tzinfo=CAIRO))
            .values_list("day", flat=True).distinct()
        )
        today = cairo_day(now)
        return Response({
            "timezone": "Africa/Cairo",
            "days": days,
            "weeks": weeks,
            "active_days": sum(day["total"] > 0 for day in days),
            "streak": {
                "current_days": streak_length(qualifying_days, today),
                "qualifying_dates": sorted(day.isoformat() for day in qualifying_days if starts[0] <= day <= today),
            },
        })


class LearningOverviewView(AccountAPIView):
    """GET /me/learning/overview: current bands per course and lecture, and concepts to practise next."""

    permission_classes = [*AccountAPIView.permission_classes, IsActiveStudent]

    def get(self, request):
        query = parse(DashboardQuery, request.query_params.dict())
        rows = course_rows(enrolled_learners(request.user, query.get("course_id")), timezone.now())
        return Response({"summary": overall_summary(rows), "courses": [self.course(row) for row in rows]})

    @staticmethod
    def course(row):
        graph = row["graph"]
        header = course_header(row)
        if graph is None:
            return {**header, "bands": empty_bands(), "total": 0, "lectures": [], "focus": [], "gaps": []}
        states = {cid: graph.state(cid) for cid in graph.concepts}
        lectures = lecture_concepts(list(graph.concepts.values()), row["pages"])
        placed = {cid for lecture in lectures for cid in lecture["concept_ids"]}

        def group(cids):
            bands = empty_bands()
            for cid in cids:
                bands[states[cid]["evidence_band"]] += 1
            return {"bands": bands, "total": len(cids)}

        groups = [{"key": lecture["key"], "title": lecture["title"], "session_type": lecture["session_type"], **group(lecture["concept_ids"])} for lecture in lectures]
        other = [cid for cid in graph.concepts if cid not in placed]
        if other:
            groups.append({"key": None, "title": None, "session_type": None, **group(other)})
        developing = sorted((s for s in states.values() if s["evidence_band"] == "developing"), key=lambda s: (s["p_mastery"], s["concept_id"]))
        return {
            **header,
            **group(list(graph.concepts)),
            "lectures": groups,
            "focus": [{key: s[key] for key in ("concept_id", "objective_id", "label", "evidence_band", "n_evidence")} for s in developing[:FOCUS_LIMIT]],
            "gaps": prerequisite_gaps(row),
        }


def prerequisite_gaps(row):
    """Phase 6: prerequisite gaps from diagnosis episodes on the current release, latest per target/prerequisite.

    `suspected`: a check is still collecting evidence. `confirmed`: the check confirmed the gap and no
    reassessment cleared it. `pending_reassessment`: confirmed and in remediation or reassessment.
    Cleared and inconclusive checks are not gaps; unassessed concepts never appear here.
    """
    from apps.learning.continuity import course_href, course_lectures, lecture_href
    from apps.learning.models import DiagnosisEpisode

    graph = row["graph"]
    latest = {}
    for episode in DiagnosisEpisode.objects.filter(
        learner=row["learner"], course_id=row["course_id"], release_id=graph.release_id,
    ).order_by("created_at", "id"):
        latest[(episode.target_objective_id, episode.prerequisite_objective_id)] = episode
    lectures = None
    gaps = []
    for episode in latest.values():
        if episode.stage == "diagnosing":
            status = "suspected"
        elif episode.outcome == "confirmed" and episode.reassessment != "cleared":
            status = "pending_reassessment" if episode.stage in ("remediating", "reassessing") else "confirmed"
        else:
            continue
        target = graph.concept_of.get(episode.target_objective_id)
        prerequisite = graph.concept_of.get(episode.prerequisite_objective_id)
        if target is None or prerequisite is None:
            continue
        if lectures is None:
            lectures = course_lectures(row["course_id"], graph, row["pages"])
        lecture = next((item for item in lectures if target in item["all_concepts"]), None)
        keys = ("concept_id", "objective_id", "label", "evidence_band")
        gaps.append({
            "episode_id": str(episode.pk), "status": status, "stage": episode.stage, "open": episode.stage != "closed",
            "target": {key: graph.state(target)[key] for key in keys},
            "prerequisite": {key: graph.state(prerequisite)[key] for key in keys},
            "updated_at": episode.updated_at,
            "href": lecture_href(row["course_id"], lecture["key"], target) if lecture else course_href(row["course_id"]),
        })
    return sorted(gaps, key=lambda gap: (gap["status"] != "pending_reassessment", gap["status"] != "confirmed", gap["episode_id"]))
