# ruff: noqa: F811  (the shared `student` fixture is imported, then requested by name)
"""Phase 5 diagnosis episodes through the API: lifecycle, evidence binding, limits and authorization."""

import pytest
from django.utils import timezone

from apps.accounts.models import Account, Learner
from apps.core.middleware import tenant_context
from apps.learning.models import (
    Delivery,
    DiagnosisEpisode,
    InteractionEvent,
    MasterySnapshot,
)
from apps.learning.tests.test_learning_page import (
    CONCEPTS,
    COURSE,
    EDGES,
    ROOT,
    TARGET,
    history,
    objective,
    readiness,
    student,  # noqa: F401  (pytest fixture)
)
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
SEQ = iter(range(10_000, 20_000))


def start(client, prerequisite, **extra):
    return client.post(ROOT + "diagnosis", {"target_objective_id": TARGET, "prerequisite_objective_id": objective(prerequisite), **extra}, format="json")


def act(client, episode_id, action):
    return client.post(f"{ROOT}diagnosis/{episode_id}/{action}", {}, format="json")


def answer(client, episode_id, option="a", hint=False):
    item = act(client, episode_id, "practice")
    assert item.status_code == 200, item.data
    if hint:
        # What a hint does before the answer (the fixture items carry no hint text).
        Delivery.objects.filter(pk=item.data["delivery_id"]).update(assisted=True, hints_used=1)
    result = client.post(f"/api/v1/courses/{COURSE}/attempts", {"delivery_id": item.data["delivery_id"], "client_sequence": next(SEQ), "selected_option_id": option}, format="json")
    assert result.status_code == 200, result.data
    return item.data


def test_start_is_bound_and_idempotent_and_needs_a_prerequisite_within_two_levels(student):
    history(student, A="111", B="000", D="111")
    first = start(student, "B")
    assert first.status_code == 201
    data = first.data
    assert (data["stage"], data["outcome"], data["depth"], data["target"]["objective_id"], data["prerequisite"]["concept_id"]) == ("diagnosing", None, 2, TARGET, "B")
    assert data["policy_version"] == "d43-provisional-1"
    again = start(student, "B")
    assert again.status_code == 200 and again.data["id"] == data["id"]
    assert start(student, "C").status_code == 400  # depth three
    assert start(student, "T").status_code == 400
    assert student.get(ROOT + "diagnosis", {"target_objective_id": TARGET}).data["active"]["id"] == data["id"]


def test_confirmed_gap_then_remediation_reassessment_and_return(student):
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    answer(student, episode["id"], option="b")
    evaluated = act(student, episode["id"], "evaluate").data
    assert (evaluated["stage"], evaluated["outcome"]) == ("remediating", "confirmed")
    assert (readiness(student)["recommended_action"], readiness(student)["reason_code"]) == ("remediate", "confirmed_gap")
    remediation = answer(student, episode["id"])
    assert remediation["episode_stage"] == "remediating"
    assert act(student, episode["id"], "evaluate").data["stage"] == "remediating"  # remediation never decides
    assert act(student, episode["id"], "reassess").data["stage"] == "reassessing"
    answer(student, episode["id"])
    after = act(student, episode["id"], "evaluate").data
    b = next(p for p in readiness(student)["prerequisites"] if p["concept_id"] == "B")
    if b["warning_level"] == "significant":
        assert (after["stage"], after["reassessment"]) == ("remediating", "not_cleared")
    elif b["warning_level"] in (None, "minor"):
        assert (after["stage"], after["reassessment"], after["outcome"]) == ("closed", "cleared", "confirmed")
    assert after["answers"] == {"diagnosing": 1, "remediating": 1, "reassessing": 1}


def test_cleared_gap_returns_to_target(student):
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    answer(student, episode["id"])
    answer(student, episode["id"])
    closed = act(student, episode["id"], "evaluate").data
    assert (closed["stage"], closed["outcome"]) == ("closed", "cleared") and closed["closed_at"]
    data = readiness(student)
    assert (data["recommended_action"], data["reason_code"], data["warning_level"]) == ("proceed", "gap_resolved", None)


def test_missing_and_assisted_evidence_never_confirm(student):
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    assert act(student, episode["id"], "evaluate").data["stage"] == "diagnosing"  # no stage answer yet
    for _ in range(3):  # every approved item answered wrongly but with a hint: not independent
        answer(student, episode["id"], option="b", hint=True)
    closed = act(student, episode["id"], "evaluate").data
    assert (closed["stage"], closed["outcome"]) == ("closed", "inconclusive")
    assert readiness(student)["recommended_action"] == "diagnostic_first"  # not confirmed


def test_a_generic_answer_outside_an_episode_never_confirms(student):
    from apps.learning.tests.test_learning_page import answer_live, warn

    history(student, A="111", B="000", D="111")
    assert warn(student, "B", "diagnostic_started", 1).status_code == 201
    answer_live(student, "B", 2, option="b")
    assert readiness(student)["recommended_action"] == "diagnostic_first"
    episode = start(student, "B").data
    assert act(student, episode["id"], "evaluate").data["stage"] == "diagnosing"  # unbound answers do not count


def test_exit_is_advisory_and_records_no_outcome(student):
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    exited = act(student, episode["id"], "exit").data
    assert (exited["stage"], exited["outcome"], exited["exit_reason"]) == ("closed", None, "learner_exit")
    assert act(student, episode["id"], "practice").status_code == 409
    assert readiness(student)["can_proceed"] is True
    assert start(student, "B").status_code == 201  # a new check can start


def test_two_level_nesting_and_cycle_refusal(student):
    history(student, A="000", B="000", D="111")
    parent = start(student, "A").data
    assert parent["depth"] == 1
    assert [c["concept_id"] for c in parent["nested_candidates"]] == ["B"]
    child = start(student, "B", parent_id=parent["id"])
    assert child.status_code == 201 and (child.data["depth"], child.data["parent_id"]) == (2, parent["id"])
    assert child.data["nested_candidates"] == []
    assert start(student, "C", parent_id=child.data["id"]).status_code == 400  # three levels
    assert start(student, "D", parent_id=parent["id"]).status_code == 400  # not a prerequisite of A
    act(student, parent["id"], "exit")
    assert start(student, "B", parent_id=parent["id"]).status_code in (200, 400)  # ended parent: no new child
    assert DiagnosisEpisode.objects.filter(depth=3).count() == 0


def test_release_change_closes_without_outcome(student):
    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    concepts = [{"id": cid, "label": {"ar": cid, "en": cid}, "evidenceIds": evidence} for cid, evidence, _ in CONCEPTS]
    edges = [{"from": src, "to": dst, "type": kind, "reason": {"ar": "r", "en": "r"}} for src, dst, kind in EDGES]
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "release:13", {"graph": {"concepts": concepts, "edges": edges}, "publishedAt": "2026-12-01T00:00:00Z"})
    closed = act(student, episode["id"], "practice")
    assert closed.status_code == 200 and (closed.data["stage"], closed.data["outcome"], closed.data["exit_reason"]) == ("closed", None, "release_changed")
    assert DiagnosisEpisode.objects.get(pk=episode["id"]).stage == "closed"


def test_episodes_are_private_and_evaluation_writes_no_mastery(student, settings):
    from rest_framework.test import APIClient

    from apps.accounts.services import accept_consent
    from apps.reference.models import RefCourseAccess, RefMembership, RefUser

    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    answer(student, episode["id"], option="b")
    snapshots, events = MasterySnapshot.objects.count(), InteractionEvent.objects.count()
    act(student, episode["id"], "evaluate")
    assert (MasterySnapshot.objects.count(), InteractionEvent.objects.count()) == (snapshots, events)
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="other-learner", name={})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id="other-learner", role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id="other-learner", course_id=COURSE, access_role="student", active=True)
    other = Account.objects.create_user(university_email="other@example.test", ref_user_id="other-learner")
    accept_consent(other, COURSE, settings.CONSENT_VERSION)
    client = APIClient()
    client.force_authenticate(other)
    assert act(client, episode["id"], "evaluate").status_code == 404
    assert act(client, episode["id"], "exit").status_code == 404
    assert client.get(ROOT + "diagnosis", {"target_objective_id": TARGET}).data["episodes"] == []
    assert act(student, episode["id"], "unknown").status_code == 404
    assert student.post(f"{ROOT}diagnosis/{episode['id']}/evaluate", {"outcome": "cleared"}, format="json").status_code == 400


def test_erasure_removes_episodes(student):
    from apps.learning.erase import erase_learner

    history(student, A="111", B="000", D="111")
    episode = start(student, "B").data
    learner = Learner.objects.get(account=student.handler._force_user, course_id=COURSE)
    assert DiagnosisEpisode.objects.filter(pk=episode["id"]).exists()
    erase_learner(learner.pk)
    assert not DiagnosisEpisode.objects.exists()
    assert timezone.now()
