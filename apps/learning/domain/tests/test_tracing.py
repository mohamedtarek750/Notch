from datetime import datetime, timedelta, timezone

from apps.learning.domain.attempt import Attempt
from apps.learning.domain.mastery import derive_objective
from apps.learning.domain.tracing import TraceEstimate


def test_tracer_receives_only_chronological_independent_evidence():
    now = datetime(2026, 12, 4, tzinfo=timezone.utc)
    attempts = [
        Attempt(True, "target", now, True, "a"),
        Attempt(False, "target", now, False, "a"),
        Attempt(True, "target", now, False, "a"),
        Attempt(True, "target", now - timedelta(days=1), False, "b"),
        Attempt(True, "other", now, False, "c"),
        Attempt(None, "target", now, False, "d"),
    ]

    def substitute(outcomes):
        assert outcomes == [True, False]
        return TraceEstimate(0.42, "alternate-test")

    state = derive_objective(attempts, "target", now, tracer=substitute)

    assert state["mastery_probability"] == 0.42
    assert state["tracer_version"] == "alternate-test"
    assert state["independent_families"] == 2
    assert state["correct_families"] == 1
    assert state["status"] == "developing"
