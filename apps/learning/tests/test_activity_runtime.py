import json

import pytest

from apps.learning.activity_runtime import CHECKPOINT_OUTCOMES, mock_checkpoint
from apps.learning.learning_blocks import BLOCK_REGISTRY
from apps.learning.models import Delivery, InteractionEvent, MasterySnapshot
from scripts.activity_lab import data, transition


def run(revision="lab-recall-v1", mode="guided", **extra):
    return transition(
        {"profile": 0, "scenario": "ready", "revision": revision, "mode": mode} | extra
    )


@pytest.mark.parametrize("mode", ["guided", "exploratory", "challenge"])
def test_recall_modes_snapshot_and_completion(mode):
    initial = run(mode=mode)
    assert initial["recall"] == ([3, 5] if mode != "challenge" else None)
    assert initial["visible"] is (mode != "challenge")
    adjusted = run(
        mode=mode,
        snapshot=initial["snapshot"],
        action={"type": "adjust", "cell": "tp", "value": 4},
    )
    if mode == "challenge":
        adjusted = run(
            mode=mode,
            snapshot=adjusted["snapshot"],
            action={"type": "predict", "answer": [1, 2]},
        )
        assert "Prediction matches" in adjusted["feedback"]
    assert adjusted["recall"] == [1, 2]
    done = run(mode=mode, snapshot=adjusted["snapshot"], action={"type": "complete"})
    assert done["completed"] and done["event"] == "completed"
    restored = run(mode=mode, snapshot=json.loads(json.dumps(done["snapshot"])))
    assert restored["completed"] and restored["event"] == "resumed"
    reset = run(mode=mode, snapshot=done["snapshot"], action={"type": "reset"})
    assert reset["snapshot"] == initial["snapshot"]


def test_undefined_recall_and_invalid_action():
    first = run(action={"type": "adjust", "cell": "tp", "value": 0})
    zero = run(
        snapshot=first["snapshot"], action={"type": "adjust", "cell": "fn", "value": 0}
    )
    assert (
        zero["visible"] and zero["recall"] is None and "undefined" in zero["feedback"]
    )
    for action in (
        {"type": "adjust", "cell": "tp", "value": True},
        {"type": "adjust", "cell": "tp", "value": 1001},
        {"type": "complete"},
    ):
        with pytest.raises(ValueError):
            run(action=action)


def test_resume_rejects_stale_invalid_cross_profile_and_revoked():
    saved = run()["snapshot"]
    with pytest.raises(ValueError, match="incompatible"):
        run(snapshot=saved | {"templateVersion": 2})
    with pytest.raises(ValueError, match="incompatible"):
        run(snapshot=saved, profile=1)
    with pytest.raises(ValueError):
        run(snapshot=saved | {"actions": [{"type": "complete"}]})
    for scenario in ("revoked", "obsolete", "invalid"):
        with pytest.raises(ValueError, match="unavailable"):
            run(snapshot=saved, scenario=scenario)


@pytest.mark.parametrize("revision", ["lab-example-v1", "lab-exercise-v1"])
def test_progressive_reveal(revision):
    state = run(revision)
    assert state["shown"] == 1 and not state["canComplete"]
    for expected in (2, 3):
        state = run(revision, snapshot=state["snapshot"], action={"type": "advance"})
        assert state["shown"] == expected
    assert run(revision, snapshot=state["snapshot"], action={"type": "complete"})[
        "completed"
    ]


def test_fixture_plans_and_registry_isolation():
    plans = [data(profile, "ready")["plan"] for profile in range(6)]
    assert len({tuple(plan) for plan in plans}) >= 3
    assert all(plan[-1] == "lab-checkpoint" for plan in plans)
    assert not any(
        definition.renderer_available for definition in BLOCK_REGISTRY.values()
    )


@pytest.mark.django_db
def test_checkpoint_and_activity_do_not_write_learning_records():
    models = (Delivery, InteractionEvent, MasterySnapshot)
    before = [model.objects.count() for model in models]
    for outcome in CHECKPOINT_OUTCOMES:
        assert run("lab-checkpoint", outcome=outcome) == mock_checkpoint(outcome)
    run(action={"type": "adjust", "cell": "tp", "value": 5})
    assert [model.objects.count() for model in models] == before
