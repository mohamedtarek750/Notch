import pytest

from apps.accounts.models import Preference
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    LearningSession,
    MasterySnapshot,
)
from scripts.effectiveness_lab import EffectivenessStore


@pytest.mark.django_db
def test_connected_workspace_checkpoints_teach_future_plans_without_writing_academic_records():
    models = (Delivery, InteractionEvent, LearningSession, MasterySnapshot, Preference)
    before = [model.objects.count() for model in models]
    store = EffectivenessStore()
    report = store.handle({"operation": "start", "profile": 5, "scenario": "connected"})
    multi, *controls = report["associations"]
    assert multi["status"] == "ambiguous" and multi["correct"]
    assert len(multi["exposures"]) == 2
    assert any(
        row["revision"] == "lab-recall-v1" and row["id"] in multi["exposures"]
        for row in report["exposures"]
    )
    assert [row["correct"] for row in controls] == [False] * 4 + [True] * 4
    assert all(
        row["status"] == "associated" and len(row["exposures"]) == 1 for row in controls
    )
    assert report["estimates"]["concept"]["example"]["effectiveness"] == 1
    assert report["estimates"]["concept"]["example"]["reliability"] == 1
    assert report["estimates"]["concept"]["short"]["effectiveness"] == 0
    assert report["before"][0]["kind"] == "explanation"
    assert report["after"][0]["kind"] == "worked_example"
    assert report["plan"] == ["worked_example", "simulation", "practice_checkpoint"]
    assert (
        report["saved"] == "short"
        and report["suggestion"]["proposed_presentation"] == "example"
    )

    token = report["token"]
    deferred = store.handle(
        {"operation": "decision", "token": token, "decision": "defer"}
    )
    assert deferred["saved"] == "short" and deferred["suggestion"] is None
    for _ in range(3):
        store.handle({"operation": "advance", "token": token})
    rejected = store.handle(
        {"operation": "decision", "token": token, "decision": "reject"}
    )
    assert rejected["saved"] == "short" and rejected["estimates"] == report["estimates"]
    for _ in range(7):
        store.handle({"operation": "advance", "token": token})
    accepted = store.handle(
        {"operation": "decision", "token": token, "decision": "accept"}
    )
    assert (
        accepted["saved"] == "example"
        and accepted["associations"] == report["associations"]
    )
    assert [model.objects.count() for model in models] == before
