"""Student Dashboard Learning Analytics: /me/learning/history, /activity and /overview."""

from datetime import date, datetime, time, timedelta

import pytest
from django.conf import settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Account, Learner
from apps.core.middleware import tenant_context
from apps.learning.dashboard import CAIRO, week_starts
from apps.learning.models import Delivery, InteractionEvent
from apps.learning.tests.test_learning_page import (  # noqa: F401  (student is a fixture)
    COURSE,
    engine_rows,
    history,
    learner_of,
    objective,
    student,
)
from apps.reference.models import RefCourseAccess, RefEvidenceChunk, RefMaterialVersion, RefMembership, RefUser

pytestmark = pytest.mark.django_db
ME = "/api/v1/me/learning/"


def answer_at(learner, cid, outcome, when, sequence):
    family = f"dash:{cid}:{sequence}"
    delivery = Delivery.objects.create(learner=learner, item_id=family, item_digest="a" * 64, key_ref="a", choice_ids=["a", "b"], family_id=family, objective_id=objective(cid), difficulty="easy", context="practice")
    InteractionEvent.objects.create(
        learner=learner, course_id=learner.course_id, event_type="answer_submitted", occurred_at=when, received_at=when,
        client_sequence=sequence, delivery=delivery, item_id=family, objective_id=objective(cid), assisted_at_submission=False,
        is_correct=outcome == "1", payload={"context": "practice"},
    )


def midweek_noon(start):
    return datetime.combine(start + timedelta(days=3), time(12), tzinfo=CAIRO)


def get(client, view, **params):
    response = client.get(ME + view, params)
    assert response.status_code == 200, response.data
    return response.data


def test_history_replays_the_approved_bands_at_each_week_end(student):
    learner = learner_of(student)
    starts = week_starts(timezone.now(), 4)
    for n in range(3):
        answer_at(learner, "A", "1", midweek_noon(starts[1]), 100 + n)
    answer_at(learner, "B", "0", midweek_noon(starts[2]), 200)
    data = get(student, "history", weeks=4)
    assert data["timezone"] == "Africa/Cairo" and data["scope"] == "current_published_release"
    assert [week["week_start"] for week in data["weeks"]] == [start.isoformat() for start in starts]
    assert all(week["total"] == 7 for week in data["weeks"])
    # Evidence recorded later never counts in an earlier week.
    assert data["weeks"][0]["bands"] == {"mastered": 0, "developing": 0, "insufficient_evidence": 0, "not_assessed": 7}
    assert data["weeks"][1]["bands"] == {"mastered": 1, "developing": 0, "insufficient_evidence": 0, "not_assessed": 6}
    assert data["weeks"][2]["bands"] == {"mastered": 1, "developing": 0, "insufficient_evidence": 1, "not_assessed": 5}
    assert data["weeks"][3]["bands"] == data["weeks"][2]["bands"]
    assert data["insufficient_history"] is False
    assert data["courses"] == [{"course_id": COURSE, "title": {"ar": "Course", "en": "Course"}, "published": True, "release_id": "release:12"}]


def test_weeks_start_on_saturday_in_cairo():
    # Friday 23:30 Cairo is still the week that began the previous Saturday; Saturday 00:30 starts a new one.
    friday = datetime(2026, 12, 4, 23, 30, tzinfo=CAIRO)
    saturday = datetime(2026, 12, 5, 0, 30, tzinfo=CAIRO)
    assert week_starts(friday, 2) == [date(2026, 11, 21), date(2026, 11, 28)]
    assert week_starts(saturday, 1) == [date(2026, 12, 5)]
    assert all(start.weekday() == 5 for start in week_starts(saturday, 4))


def test_history_without_evidence_is_insufficient_not_zero(student):
    data = get(student, "history")
    assert len(data["weeks"]) == 8
    assert data["insufficient_history"] is True
    assert all(week["bands"]["not_assessed"] == week["total"] == 7 for week in data["weeks"])


def test_activity_counts_interactions_per_cairo_day_without_durations(student):
    learner = learner_of(student)
    history(student, A="10", B="1")
    InteractionEvent.objects.create(learner=learner, course_id=COURSE, event_type="hint_requested", occurred_at=timezone.now(), client_sequence=90, objective_id=objective("A"), payload={})
    InteractionEvent.objects.create(learner=learner, course_id=COURSE, event_type="prerequisite_warning", occurred_at=timezone.now(), client_sequence=91, objective_id=objective("A"), payload={})
    answer_at(learner, "C", "1", timezone.now() - timedelta(days=30), 92)
    other = Learner.objects.create(account=None, course_id=COURSE)
    answer_at(other, "A", "1", timezone.now(), 93)
    data = get(student, "activity", weeks=1)
    today = timezone.now().astimezone(CAIRO).date().isoformat()
    assert data["days"][-1] == {"date": today, "answers": 3, "hints": 1, "explanations": 0, "total": 4}
    assert sum(day["total"] for day in data["days"]) == 4
    assert data["active_days"] == 1 and data["weeks"][0]["active_days"] == 1 and data["weeks"][0]["answers"] == 3
    assert not any("duration" in key or "minutes" in key for day in data["days"] for key in day)


def test_overview_groups_current_bands_by_lecture_and_lists_concepts_to_practise(student):
    engine_rows(
        (RefMaterialVersion, {"id": "mv-10", "course_id": COURSE, "source_key": "LEC-10", "title": "Lecture 10", "role": "instructor", "hash": "h10", "created_at": timezone.now()}),
        (RefMaterialVersion, {"id": "mv-2", "course_id": COURSE, "source_key": "LEC-2", "title": "Lecture 2", "role": "instructor", "hash": "h2", "created_at": timezone.now()}),
        (RefEvidenceChunk, {"id": "e1", "version_id": "mv-10", "course_id": COURSE, "text_content": "x"}),
        (RefEvidenceChunk, {"id": "e2", "version_id": "mv-2", "course_id": COURSE, "text_content": "x"}),
    )
    history(student, A="111", B="110", S="1")
    [course] = get(student, "overview")["courses"]
    assert (course["course_id"], course["published"], course["total"]) == (COURSE, True, 7)
    assert course["bands"] == {"mastered": 1, "developing": 1, "insufficient_evidence": 1, "not_assessed": 4}
    assert [(g["key"], g["title"], g["total"]) for g in course["lectures"]] == [("LEC-2", "Lecture 2", 1), ("LEC-10", "Lecture 10", 3), (None, None, 3)]
    assert course["lectures"][1]["bands"] == {"mastered": 1, "developing": 1, "insufficient_evidence": 1, "not_assessed": 0}
    assert [f["concept_id"] for f in course["focus"]] == ["B"]
    assert set(course["focus"][0]) == {"concept_id", "objective_id", "label", "evidence_band", "n_evidence"}


def test_scope_is_the_students_own_active_enrollments(student):
    assert student.get(ME + "overview", {"course_id": "OTHER"}).status_code == 404
    assert student.get(ME + "history", {"unknown": "1"}).status_code == 400
    assert student.get(ME + "history", {"weeks": "0"}).status_code == 400
    assert APIClient().get(ME + "overview").status_code in (401, 403)
    with tenant_context():
        RefCourseAccess.objects.filter(course_id=COURSE).update(active=False)
    assert get(student, "overview")["courses"] == []
    assert student.get(ME + "overview", {"course_id": COURSE}).status_code == 404


def test_staff_have_no_student_learning_dashboard(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="dash-staff", name={})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id="dash-staff", role="instructor", active=True)
    client = APIClient()
    client.force_authenticate(Account.objects.create_user(university_email="dash-staff@example.test", ref_user_id="dash-staff"))
    for view in ("history", "activity", "overview"):
        assert client.get(ME + view).status_code == 404
