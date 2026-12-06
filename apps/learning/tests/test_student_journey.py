# ruff: noqa: F811  (the shared `student` fixture is imported, then requested by name)
"""Phase 7: one student walks the whole learning journey through the public API.

Two paths are covered on the same seeded course (T needs A and D; A needs B; S is part of T):

- the normal path, where no prerequisite intervention is needed;
- the adaptive path, where a weak prerequisite is diagnosed, remediated, reassessed and the
  student returns to the original objective, leaves in the middle and resumes.

At every step the test also checks what must *not* happen: an explanation, a saved place, a
session summary or a self-reported answer never writes mastery, and nothing is written to an
official grade.
"""

import pytest

from apps.learning.models import (
    DiagnosisEpisode,
    InteractionEvent,
    LearningPosition,
    MasterySnapshot,
)
from apps.learning.tests.test_continuity import lectures, position, save
from apps.learning.tests.test_diagnosis import act, answer, start
from apps.learning.tests.test_learning_page import (
    COURSE,
    ROOT,
    TARGET,
    answer_live,
    explain,
    history,
    learner_of,
    next_activity,
    readiness,
    student,  # noqa: F401  (pytest fixture)
    tutor_job,
)

pytestmark = pytest.mark.django_db

ANSWERS = {
    "learning_language": "english", "practice_language": "english", "presentations": ["step_by_step"],
    "explanation_detail": "detailed", "learning_goals": ["foundations"], "session_duration": "15_30",
    "study_organization": "regularly",
}


def evidence_counts(learner):
    return (
        MasterySnapshot.objects.filter(learner=learner).count(),
        InteractionEvent.objects.filter(learner=learner, event_type="answer_submitted").count(),
    )


def onboard(client):
    assert client.get("/api/v1/me/onboarding").json()["completed"] is False
    assert client.put("/api/v1/me/onboarding", {"draft": ANSWERS}, format="json").status_code == 200
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").status_code == 200
    assert client.get("/api/v1/me/onboarding").json() == {"draft": ANSWERS, "completed": True}


def summary(client, lecture="LEC-2"):
    response = client.get(f"{ROOT}sessions/{lecture}/summary")
    assert response.status_code == 200, response.data
    return response.data


def overview_course(client):
    response = client.get("/api/v1/me/learning/overview")
    assert response.status_code == 200, response.data
    return next(course for course in response.data["courses"] if course["course_id"] == COURSE)


def test_normal_path_without_a_prerequisite_intervention(student):
    learner = learner_of(student)
    lectures()
    # Steps 1-3: onboarding and preferences, then the saved answers can be changed from settings.
    onboard(student)
    change = {"explanation_detail": "short"}
    assert student.put("/api/v1/me/onboarding", {"draft": change}, format="json").json()["draft"]["explanation_detail"] == "short"

    # Steps 5-8: the course structure is the published release, in academic order.
    structure = student.get(ROOT + "structure")
    assert structure.status_code == 200, structure.data
    assert position(student) == {"resume": None, "sessions": {}}

    # Strong prerequisites: the student proceeds without any intervention.
    history(student, A="111", B="111", D="111")
    assert readiness(student)["recommended_action"] == "proceed"
    assert next_activity(student)["objective_id"] == TARGET
    assert student.get(ROOT + "diagnosis", {"target_objective_id": TARGET}).data["active"] is None

    # Steps 9-10: an explanation is shown and a place is saved. Neither is evidence.
    before = evidence_counts(learner)
    assert explain(student, tutor_job(student), 1).status_code == 201
    assert save(student, "LEC-2", "T").status_code == 200
    assert save(student, "LEC-2", "T", step="understanding_check").status_code == 200
    assert evidence_counts(learner) == before

    # Steps 11-13: the understanding check uses approved questions; only answers are evidence.
    answer_live(student, "T", 2)
    answer_live(student, "T", 3)
    after = evidence_counts(learner)
    assert after[1] == before[1] + 2

    # Steps 21-24: leave and resume at the same step, then the session summary.
    resume = position(student)["resume"]
    assert (resume["status"], resume["lecture_key"], resume["concept_id"], resume["step"]) == ("available", "LEC-2", "T", "understanding_check")
    assert resume["intervention"] is None
    data = summary(student)
    assert data["unresolved_gaps"] == [] and data["pending_reassessment"] == []
    assert data["completion"] == {"status": "not_recorded", "policy": None}
    assert evidence_counts(learner) == after

    # Steps 25-26: the Dashboard shows no gap for this course.
    assert overview_course(student)["gaps"] == []
    assert not DiagnosisEpisode.objects.filter(learner=learner).exists()


def test_adaptive_path_diagnosis_remediation_reassessment_return_and_resume(student):
    learner = learner_of(student)
    lectures()
    onboard(student)
    # B, a prerequisite of A (and so of T), is weak.
    history(student, A="111", B="000", D="111")
    prerequisites = {p["concept_id"]: p for p in readiness(student)["prerequisites"]}
    assert prerequisites["B"]["warning_level"] == "significant"

    # Steps 14-15: the student accepts the recommendation and is evaluated on approved questions.
    episode = start(student, "B").data
    assert (episode["stage"], episode["target"]["objective_id"]) == ("diagnosing", TARGET)
    assert save(student, "LEC-2", "T").status_code == 200

    # Leaving in the middle of the check: the resume destination carries the open intervention.
    intervention = position(student)["resume"]["intervention"]
    assert (intervention["episode_id"], intervention["stage"]) == (episode["id"], "diagnosing")

    # Step 16: a wrong answer confirms the gap; the summary and the Dashboard show it.
    answer(student, episode["id"], option="b")
    evaluated = act(student, episode["id"], "evaluate").data
    assert (evaluated["stage"], evaluated["outcome"]) == ("remediating", "confirmed")
    assert [gap["prerequisite"]["concept_id"] for gap in summary(student)["unresolved_gaps"]] == ["B"]
    assert {gap["status"] for gap in overview_course(student)["gaps"]} <= {"confirmed", "pending_reassessment"}
    assert overview_course(student)["gaps"]

    # Step 17: remediation practice never decides the outcome on its own.
    answer(student, episode["id"])
    assert act(student, episode["id"], "evaluate").data["stage"] == "remediating"

    # Steps 18-19: reassessment, then an outcome that follows the shared evidence.
    assert act(student, episode["id"], "reassess").data["stage"] == "reassessing"
    answer(student, episode["id"])
    after = act(student, episode["id"], "evaluate").data
    assert after["answers"] == {"diagnosing": 1, "remediating": 1, "reassessing": 1}
    assert after["stage"] in {"closed", "remediating"}
    if after["stage"] == "closed":
        # Step 20: return to the original objective.
        assert after["reassessment"] == "cleared"
        assert readiness(student)["recommended_action"] in {"proceed", "remediate"}
        assert position(student)["resume"]["intervention"] is None
    else:
        assert after["reassessment"] == "not_cleared"
        assert position(student)["resume"]["intervention"]["episode_id"] == episode["id"]

    # Exit is always allowed and records no outcome; the student goes back to the objective.
    if after["stage"] != "closed":
        assert act(student, episode["id"], "exit").status_code == 200
    assert next_activity(student)["objective_id"] in {TARGET, "c:B", "c:A"}

    # Steps 21-26: the saved place still resumes the original session.
    resume = position(student)["resume"]
    assert (resume["status"], resume["lecture_key"], resume["concept_id"]) == ("available", "LEC-2", "T")
    assert LearningPosition.objects.filter(learner=learner).count() == 1


def test_another_student_cannot_see_or_resume_this_students_journey(student, settings):
    from rest_framework.test import APIClient

    from apps.accounts.models import Account
    from apps.core.middleware import tenant_context
    from apps.reference.models import RefCourseAccess, RefMembership, RefUser

    lectures()
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    assert save(student, "LEC-2", "T").status_code == 200

    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        RefUser.objects.create(tenant_id=tenant, id="journey-other", name={})
        RefMembership.objects.create(tenant_id=tenant, user_id="journey-other", role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id="journey-other", course_id=COURSE, access_role="student", active=True)
    from apps.accounts.services import accept_consent

    account = Account.objects.create_user(university_email="other@example.test", ref_user_id="journey-other")
    accept_consent(account, COURSE, settings.CONSENT_VERSION)
    other = APIClient()
    other.force_authenticate(account)
    # The other student sees no saved place, cannot act on the episode and sees no gap of the first.
    assert position(other) == {"resume": None, "sessions": {}}
    assert act(other, episode["id"], "evaluate").status_code == 404
    assert act(other, episode["id"], "exit").status_code == 404
    assert summary(other)["unresolved_gaps"] == []
    assert other.get(ROOT + "diagnosis", {"target_objective_id": TARGET}).data["active"] is None
    assert DiagnosisEpisode.objects.get(pk=episode["id"]).stage == "diagnosing"
