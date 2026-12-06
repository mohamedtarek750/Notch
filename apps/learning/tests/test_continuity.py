# ruff: noqa: F811  (the shared `student` fixture is imported, then requested by name)
"""Phase 6 learning continuity: saved resume positions, their validation and session summaries."""

import pytest
from django.db.models import QuerySet
from django.utils import timezone

from apps.accounts.models import Learner
from apps.core.middleware import tenant_context
from apps.learning.continuity import resume_for
from apps.learning.models import (
    DiagnosisEpisode,
    InteractionEvent,
    LearningPosition,
    MasterySnapshot,
)
from apps.learning.tests.test_diagnosis import act, answer, start
from apps.learning.tests.test_learning_page import (
    CONCEPTS,
    COURSE,
    EDGES,
    ROOT,
    TARGET,
    engine_rows,
    history,
    student,  # noqa: F401  (pytest fixture)
)
from apps.reference.models import RefEvidenceChunk, RefMaterialVersion
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db


def lectures():
    """LEC-2 teaches T (and its sub-concept S); LEC-10 teaches A and B."""
    engine_rows(
        (RefMaterialVersion, {"id": "mv-10", "course_id": COURSE, "source_key": "LEC-10", "title": "Lecture 10", "role": "instructor", "hash": "h10", "created_at": timezone.now()}),
        (RefMaterialVersion, {"id": "mv-2", "course_id": COURSE, "source_key": "LEC-2", "title": "Lecture 2", "role": "instructor", "hash": "h2", "created_at": timezone.now()}),
        (RefEvidenceChunk, {"id": "e1", "version_id": "mv-10", "course_id": COURSE, "text_content": "x"}),
        (RefEvidenceChunk, {"id": "e2", "version_id": "mv-2", "course_id": COURSE, "text_content": "x"}),
    )


def save(client, lecture, concept, **extra):
    return client.put(ROOT + "position", {"lecture_key": lecture, "concept_id": concept, **extra}, format="json")


def position(client):
    response = client.get(ROOT + "position")
    assert response.status_code == 200, response.data
    return response.data


def learner_of(client):
    return Learner.objects.get(account=client.handler._force_user, course_id=COURSE)


def test_saved_place_resumes_the_latest_session_with_its_step(student):
    lectures()
    assert position(student) == {"resume": None, "sessions": {}}
    first = save(student, "LEC-2", "S", via_concept_id="T")
    assert first.status_code == 200, first.data
    assert first.data["status"] == "available"
    assert first.data["href"] == f"/student/courses/{COURSE}/lectures/LEC-2?concept=S&via=T"
    assert save(student, "LEC-10", "B", step="understanding_check").status_code == 200
    data = position(student)
    resume = data["resume"]
    assert (resume["lecture_key"], resume["concept_id"], resume["step"], resume["lecture_title"]) == ("LEC-10", "B", "understanding_check", "Lecture 10")
    assert resume["href"] == f"/student/courses/{COURSE}/lectures/LEC-10?concept=B&learning_step=check"
    assert resume["release_changed"] is False and resume["intervention"] is None
    assert set(data["sessions"]) == {"LEC-2", "LEC-10"}
    # One saved place per session: moving inside a session replaces it.
    assert save(student, "LEC-2", "T").status_code == 200
    assert LearningPosition.objects.filter(learner=learner_of(student)).count() == 2
    assert position(student)["sessions"]["LEC-2"]["concept_id"] == "T"
    assert resume_for(learner_of(student), COURSE)["lecture_key"] == "LEC-2"


def test_only_a_published_place_can_be_saved_and_nothing_else_is_written(student):
    lectures()
    assert save(student, "LEC-2", "A").status_code == 404  # A is taught in LEC-10
    assert save(student, "LEC-99", "T").status_code == 404
    assert save(student, "LEC-2", "S", via_concept_id="A").status_code == 404
    assert save(student, "LEC-2", "T", step="mastered").status_code == 400
    assert save(student, "LEC-2", "T", mastery=1).status_code == 400
    events, snapshots = InteractionEvent.objects.count(), MasterySnapshot.objects.count()
    assert save(student, "LEC-2", "T").status_code == 200
    # Navigation is not evidence.
    assert (InteractionEvent.objects.count(), MasterySnapshot.objects.count()) == (events, snapshots)


def test_saving_needs_consent(student):
    lectures()
    from apps.accounts.models import ConsentRecord
    from apps.accounts.privacy import utc_day
    ConsentRecord.objects.filter(learner=learner_of(student)).update(status="withdrawn", withdrawn_at=utc_day(timezone.now()))
    response = save(student, "LEC-2", "T")
    assert response.status_code == 409 and response.data["error"]["code"] == "consent_required"
    assert not LearningPosition.objects.exists()


def test_a_place_that_no_longer_exists_is_explained_with_a_safe_fallback(student):
    lectures()
    assert save(student, "LEC-2", "S", via_concept_id="T").status_code == 200
    # A new release no longer has S.
    with tenant_context():
        concepts = [{"id": cid, "label": {"ar": cid, "en": cid}, "evidenceIds": evidence, **({"scope": scope} if scope else {})} for cid, evidence, scope in CONCEPTS if cid != "S"]
        edges = [{"from": src, "to": dst, "type": kind, "reason": {"ar": "r", "en": "r"}} for src, dst, kind in EDGES if "S" not in (src, dst)]
        RecordRepository().create_graph_release(COURSE, "release:13", {"graph": {"concepts": concepts, "edges": edges}, "publishedAt": "2026-12-01T00:00:00Z"})
    resume = position(student)["resume"]
    assert (resume["status"], resume["reason"]) == ("unavailable", "concept_unavailable")
    assert resume["fallback_href"] == f"/student/courses/{COURSE}/lectures/LEC-2"
    assert "href" not in resume
    # The session itself is withdrawn by the instructor.
    with tenant_context():
        QuerySet(RefMaterialVersion).filter(id="mv-2").update(current_version=False)
    resume = position(student)["resume"]
    assert (resume["status"], resume["reason"], resume["fallback_href"]) == ("unavailable", "session_unavailable", f"/student/courses/{COURSE}")


def test_a_valid_place_from_an_older_release_says_the_course_changed(student):
    lectures()
    assert save(student, "LEC-10", "A").status_code == 200
    with tenant_context():
        concepts = [{"id": cid, "label": {"ar": cid, "en": cid}, "evidenceIds": evidence, **({"scope": scope} if scope else {})} for cid, evidence, scope in CONCEPTS]
        edges = [{"from": src, "to": dst, "type": kind, "reason": {"ar": "r", "en": "r"}} for src, dst, kind in EDGES]
        RecordRepository().create_graph_release(COURSE, "release:13", {"graph": {"concepts": concepts, "edges": edges}, "publishedAt": "2026-12-01T00:00:00Z"})
    resume = position(student)["resume"]
    assert (resume["status"], resume["release_changed"]) == ("available", True)


def test_an_interrupted_check_is_part_of_the_resume_destination(student):
    lectures()
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    assert save(student, "LEC-2", "T").status_code == 200
    intervention = position(student)["resume"]["intervention"]
    assert (intervention["episode_id"], intervention["stage"], intervention["prerequisite"]["en"]) == (episode["id"], "diagnosing", "B")
    act(student, episode["id"], "exit")
    assert position(student)["resume"]["intervention"] is None


def test_positions_are_private(student, settings):
    lectures()
    assert save(student, "LEC-2", "T").status_code == 200
    from rest_framework.test import APIClient

    from apps.accounts.models import Account
    other = APIClient()
    other.force_authenticate(Account.objects.create_user(university_email="other@example.test", ref_user_id="nobody"))
    assert other.get(ROOT + "position").status_code in (403, 404)
    assert other.put(ROOT + "position", {"lecture_key": "LEC-2", "concept_id": "T"}, format="json").status_code in (403, 404)


def test_session_summary_reads_only_persisted_evidence(student):
    lectures()
    summary = student.get(ROOT + "sessions/LEC-10/summary")
    assert summary.status_code == 200, summary.data
    data = summary.data
    assert (data["total"], data["covered"], data["assessed"], data["mastered"]) == (2, [], [], [])
    assert [c["concept_id"] for c in data["not_assessed"]] == ["A", "B"]
    assert data["completion"] == {"status": "not_recorded", "policy": None}
    history(student, A="111", B="000")
    data = student.get(ROOT + "sessions/LEC-10/summary").data
    assert [c["concept_id"] for c in data["covered"]] == ["A", "B"]
    assert [c["concept_id"] for c in data["assessed"]] == ["A", "B"]
    assert [c["concept_id"] for c in data["mastered"]] == ["A"]
    assert data["not_assessed"] == []
    assert [(a["kind"], a["concept"]["concept_id"]) for a in data["recommended_actions"]] == [("practice", "B")]
    assert data["completion"]["status"] == "not_recorded"  # Never inferred, even with evidence.
    assert student.get(ROOT + "sessions/LEC-99/summary").status_code == 404


def test_session_summary_lists_confirmed_gaps_and_pending_reassessment(student):
    lectures()
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    data = student.get(ROOT + "sessions/LEC-2/summary").data
    assert data["unresolved_gaps"] == []  # Suspected only: not a confirmed gap.
    answer(student, episode["id"], option="b")
    assert act(student, episode["id"], "evaluate").data["outcome"] == "confirmed"
    data = student.get(ROOT + "sessions/LEC-2/summary").data
    [gap] = data["unresolved_gaps"]
    assert (gap["target"]["objective_id"], gap["prerequisite"]["concept_id"], gap["stage"], gap["open"], gap["pending_reassessment"]) == (TARGET, "B", "remediating", True, True)
    assert data["pending_reassessment"] == [gap]
    assert data["recommended_actions"][0]["kind"] == "continue_check"
    act(student, episode["id"], "exit")
    data = student.get(ROOT + "sessions/LEC-2/summary").data
    assert data["unresolved_gaps"][0]["open"] is False and data["pending_reassessment"] == []
    assert data["recommended_actions"][0]["kind"] == "review_prerequisite"


def test_erasure_removes_saved_positions(student):
    from apps.learning.erase import erase_learner

    lectures()
    history(student, A="111", B="000", D="111")
    start(student, "B")
    assert save(student, "LEC-2", "T").status_code == 200
    erase_learner(learner_of(student).pk)
    assert not LearningPosition.objects.exists() and not DiagnosisEpisode.objects.exists()


def test_dashboard_gaps_come_only_from_checks(student):
    lectures()
    history(student, A="111", B="000", C="0000", D="111")

    def gaps():
        response = student.get("/api/v1/me/learning/overview")
        assert response.status_code == 200, response.data
        return next(course for course in response.data["courses"] if course["course_id"] == COURSE)["gaps"]

    assert gaps() == []  # Weak evidence alone is a practice focus, not a prerequisite gap.
    episode = start(student, "B").data
    [gap] = gaps()
    assert (gap["status"], gap["target"]["objective_id"], gap["prerequisite"]["concept_id"]) == ("suspected", TARGET, "B")
    assert gap["href"] == f"/student/courses/{COURSE}/lectures/LEC-2?concept=T"
    answer(student, episode["id"], option="b")
    act(student, episode["id"], "evaluate")
    assert gaps()[0]["status"] == "pending_reassessment"
    act(student, episode["id"], "exit")
    assert (gaps()[0]["status"], gaps()[0]["open"]) == ("confirmed", False)
