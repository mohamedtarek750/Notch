"""Exercise the guarded lecture adapter without creating academic records."""

import pytest

from scripts.personalized_workspace import WorkspaceStore


def _send(store, view, operation, **payload):
    return store.handle(
        {
            "operation": operation,
            "token": view["token"],
            "version": view["version"],
            "revision": view["revision"],
            **payload,
        }
    )


def _finish_activity(store, view):
    while view["activity"] and not view["activity"]["canComplete"]:
        view = _send(store, view, "activity", action={"type": "advance"})
    view = _send(store, view, "activity", action={"type": "complete"})
    return _send(store, view, "continue")


def test_lecture_requires_subconcept_and_whole_checks():
    store = WorkspaceStore()
    view = store.handle({"operation": "start", "profile": 0, "journey": True})
    assert view["journeyPhase"] == 0
    assert len(view["journey"]) > 4
    assert [row["stage"] for row in view["journey"]].count("subconcept_checkpoint") == 4
    assert view["journey"][-1]["stage"] == "whole_concept_checkpoint"

    for _ in range(30):
        if view["journeyPhase"] == 5:
            break
        if view["block"]["kind"] == "practice_checkpoint":
            view = _send(store, view, "checkpoint", outcome="correct_independent")
        else:
            view = _finish_activity(store, view)
    assert view["journeyPhase"] == 5
    assert view["status"] == "complete"
    assert all(row["completed"] for row in view["journey"])


def test_eligible_options_and_scoped_manual_choices_preserve_global_preference():
    store = WorkspaceStore()
    view = store.handle({"operation": "start", "profile": 0, "journey": True})
    assert view["choice"] == "automatic"
    assert view["availableChoices"] == ["automatic", "simple", "detailed"]
    with pytest.raises(ValueError, match="unavailable for this objective"):
        _send(store, view, "presentation", choice="interactive")
    view = _send(store, view, "presentation", choice="simple", scope="explanation")
    assert view["choice"] == "simple"
    assert view["savedPreference"] == "steps"
    view = _finish_activity(store, view)
    assert view["choice"] == "automatic"
    assert view["sequence"][0]["completed"]
    view = _send(store, view, "checkpoint", outcome="correct_independent")
    assert view["journeyPhase"] == 1
    view = _send(store, view, "presentation", choice="detailed", scope="session")
    view = _finish_activity(store, view)
    assert view["choice"] == "detailed"
    view = _send(store, view, "checkpoint", outcome="correct_independent")
    assert view["journeyPhase"] == 2
    assert view["choice"] == "detailed"
    assert view["savedPreference"] == "steps"
    assert sum(row["completed"] for row in view["journey"]) >= 4


def test_intermediate_failure_adapts_without_erasing_completed_work():
    store = WorkspaceStore()
    view = store.handle({"operation": "start", "profile": 0, "journey": True})
    while view["journeyPhase"] < 3:
        view = (
            _send(store, view, "checkpoint", outcome="correct_independent")
            if view["block"]["kind"] == "practice_checkpoint"
            else _finish_activity(store, view)
        )
    saved = sum(row["completed"] for row in view["journey"])
    view = _finish_activity(store, view)
    assert view["active"] == "lab-intermediate-check"
    view = _send(store, view, "checkpoint", outcome="incorrect_independent")
    assert view["journeyPhase"] == 3
    assert view["active"] != "lab-intermediate-check"
    assert sum(row["completed"] for row in view["journey"]) > saved
    assert "Review" in view["notice"]


def test_profile_sequences_differ_and_explicit_choice_is_not_silently_replaced():
    sequences = []
    for profile in (0, 1):
        store = WorkspaceStore()
        view = store.handle({"operation": "start", "profile": profile, "journey": True})
        while view["journeyPhase"] < 3:
            view = (
                _send(store, view, "checkpoint", outcome="correct_independent")
                if view["block"]["kind"] == "practice_checkpoint"
                else _finish_activity(store, view)
            )
        sequences.append(tuple(row["kind"] for row in view["sequence"]))
        if profile == 0:
            view = _send(
                store, view, "presentation", choice="detailed", scope="session"
            )
            view = _finish_activity(store, view)
            view = _send(store, view, "checkpoint", outcome="incorrect_independent")
            assert view["choice"] == "detailed"
            assert "remains in place" in view["notice"]
    assert sequences[0] != sequences[1]


def test_prerequisite_review_returns_to_original_position():
    store = WorkspaceStore()
    view = store.handle({"operation": "start", "profile": 4, "journey": True})
    while view["journeyPhase"] < 3:
        view = (
            _send(store, view, "checkpoint", outcome="correct_independent")
            if view["block"]["kind"] == "practice_checkpoint"
            else _finish_activity(store, view)
        )
    view = _finish_activity(store, view)
    view = _send(store, view, "checkpoint", outcome="assisted")
    original_active = view["active"]
    completed = sum(row["completed"] for row in view["journey"])
    view = _send(store, view, "remediation")
    assert view["remediation"]
    view = _finish_activity(store, view)
    view = _send(store, view, "checkpoint", outcome="correct_independent")
    view = _send(store, view, "return")
    assert view["active"] == original_active
    assert sum(row["completed"] for row in view["journey"]) >= completed
