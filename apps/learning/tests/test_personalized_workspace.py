import pytest

from apps.learning.models import Delivery, InteractionEvent, MasterySnapshot
from scripts.personalized_workspace import WorkspaceStore


def start(profile=0):
    store = WorkspaceStore()
    return store, store.handle({"operation": "start", "profile": profile})


def send(store, view, operation, **payload):
    return store.handle(
        {key: view[key] for key in ("token", "version", "revision")}
        | {
            "operation": operation,
            **payload,
        }
    )


def complete(store, view):
    while not view["activity"]["canComplete"]:
        view = send(store, view, "activity", action={"type": "advance"})
    view = send(store, view, "activity", action={"type": "complete"})
    return send(store, view, "continue")


def test_six_profiles_use_eligible_plans_for_same_objective():
    views = [start(profile)[1] for profile in range(6)]
    assert {view["objective"] for view in views} == {"recall.calculate"}
    assert (
        len({tuple(block["id"] for block in view["sequence"]) for view in views}) >= 3
    )
    assert all(view["sequence"][-1]["kind"] == "practice_checkpoint" for view in views)
    assert views[3]["savedPreference"] is None


def test_temporary_requests_reuse_content_and_pending_preserves_fallback():
    store, view = start()
    assert view["block"]["kind"] == "visual_explanation"
    view = send(store, view, "presentation", choice="example")
    assert view["block"]["kind"] == "worked_example" and not view["pending"]
    view = send(store, view, "presentation", choice="simple")
    assert view["block"]["kind"] == "explanation"
    view = send(store, view, "regenerate")
    assert view["pending"] and view["block"]["kind"] == "explanation"
    assert view["savedPreference"] == "steps"


def test_resume_review_and_meaningful_events_preserve_progress():
    store, view = start()
    view = complete(store, view)
    view = send(store, view, "activity", action={"type": "advance"})
    step = view["activity"]["snapshot"]
    reviewed = send(store, view, "review", review=view["sequence"][0]["id"])
    assert reviewed["review"] and reviewed["block"]["kind"] == "visual_explanation"
    view = send(store, reviewed, "resume")
    assert view["activity"]["snapshot"] == step
    for event in ("academic", "difficulty"):
        view = send(store, view, event)
        assert view["activity"]["snapshot"] == step and view["sequence"][0]["completed"]
    with pytest.raises(ValueError, match="obsolete"):
        store.handle({"operation": "resume", "token": view["token"], "version": 99})
    with pytest.raises(ValueError, match="obsolete"):
        store.handle({"operation": "resume", "token": "invalid", "version": 1})


def test_revocation_suppresses_state_and_release_change_invalidates_progress():
    store, view = start()
    view = complete(store, view)
    revoked = send(store, view, "authorization", scenario="revoked")
    assert revoked["block"] is None and revoked["status"] == "unavailable"
    assert send(store, revoked, "resume")["activity"] is None
    fresh = send(store, revoked, "authorization", scenario="ready", newRelease=True)
    assert fresh["release"] != view["release"]
    assert not any(row["completed"] for row in fresh["sequence"])


def test_remediation_gate_preserves_and_restores_original_position():
    store, original = start(4)
    original = complete(store, original)
    original = send(store, original, "activity", action={"type": "advance"})
    view = send(store, original, "remediation")
    assert view["objective"] == "actual-positives.identify"
    with pytest.raises(ValueError):
        send(store, view, "return")
    view = complete(store, view)
    view = send(store, view, "checkpoint", outcome="correct_independent")
    assert view["canReturn"]
    restored = send(store, view, "return")
    assert restored["objective"] == original["objective"]
    assert restored["activity"]["snapshot"] == original["activity"]["snapshot"]


@pytest.mark.django_db
def test_mock_checkpoint_outcomes_do_not_create_academic_writes():
    models = (Delivery, InteractionEvent, MasterySnapshot)
    before = [model.objects.count() for model in models]
    store, view = start()
    view = complete(store, complete(store, view))
    for outcome in ("incorrect_independent", "assisted", "unavailable"):
        view = send(store, view, "checkpoint", outcome=outcome)
        assert view["active"] == "lab-checkpoint"
    view = send(store, view, "checkpoint", outcome="correct_independent")
    assert view["status"] == "complete"
    assert [model.objects.count() for model in models] == before
