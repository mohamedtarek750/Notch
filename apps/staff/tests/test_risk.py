from datetime import datetime, timedelta, timezone

import pytest

from apps.staff.domain import risk_summary

NOW = datetime(2026, 11, 30, tzinfo=timezone.utc)


def objective(**kwargs):
    return {
        "objective_id": "obj:1",
        "label": {"en": "Objective", "ar": "Objective"},
        "status": "secure",
        "independent_misses": 0,
        "episodes": 0,
        **kwargs,
    }


@pytest.mark.parametrize(
    "state,last,risk,reason",
    [
        ({}, None, "watch", "not_started"),
        ({}, NOW - timedelta(days=7), "watch", "inactive"),
        ({}, NOW - timedelta(days=7, microseconds=-1), "none", None),
        ({"status": "developing", "independent_misses": 2}, NOW, "at_risk", "stuck"),
        ({"status": "secure", "independent_misses": 2}, NOW, "none", None),
        ({"episodes": 3}, NOW, "at_risk", "repeated_diagnosis"),
        ({"episodes": 2}, NOW, "none", None),
    ],
)
def test_d31_mapping(state, last, risk, reason):
    result = risk_summary([[objective(**state)]], last, NOW)
    assert result["risk"] == risk and result["reason_code"] == reason


def test_reason_priority_and_values():
    state = objective(status="developing", independent_misses=2, episodes=3)
    result = risk_summary([[state]], NOW - timedelta(days=8), NOW)
    assert [r["kind"] for r in result["reasons"]] == [
        "stuck",
        "repeated_diagnosis",
        "inactive",
    ]
    assert result["reasons"][0]["value"] == 1
    assert result["reasons"][-1]["value"] == 8
