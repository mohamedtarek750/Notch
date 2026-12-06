from datetime import date, datetime, timezone as datetime_timezone
from zoneinfo import ZoneInfo

import pytest

from apps.learning.dashboard import cairo_day, overall_summary, streak_length


class Graph:
    def __init__(self, states):
        self.concepts = dict.fromkeys(states)
        self.states = states

    def state(self, concept_id):
        return self.states[concept_id]


def row(course_id, states):
    return {"course_id": course_id, "graph": Graph(states)}


def state(band, mastery):
    return {"evidence_band": band, "p_mastery": mastery}


def test_overall_summary_deduplicates_within_course_but_keeps_course_scoped_concepts():
    summary = overall_summary([
        row("A", {"shared": state("developing", 0.8), "new": state("not_assessed", 0.0)}),
        row("A", {"shared": state("mastered", 0.99)}),
        row("B", {"shared": state("insufficient_evidence", 0.4)}),
    ])

    assert summary["mastery"]["value"] == pytest.approx(0.6)
    assert summary["mastery"]["assessed_concepts"] == 2
    assert summary["mastered_concepts"] == 0
    assert summary["coverage"] == {
        "assessed": 2, "total": 3, "ratio": 2 / 3,
    }


def test_overall_summary_reports_no_evidence_as_unavailable():
    summary = overall_summary([row("A", {"new": state("not_assessed", 0.0)})])

    assert summary == {
        "mastery": {"value": None, "assessed_concepts": 0},
        "mastered_concepts": 0,
        "coverage": {"assessed": 0, "total": 1, "ratio": 0.0},
    }


def test_overall_summary_counts_parent_and_subconcept_as_separate_direct_evidence():
    summary = overall_summary([row("A", {
        "parent": state("developing", 0.3),
        "child": state("mastered", 0.8),
    })])

    assert summary["mastery"] == {"value": pytest.approx(0.55), "assessed_concepts": 2}
    assert summary["mastered_concepts"] == 1
    assert summary["coverage"] == {"assessed": 2, "total": 2, "ratio": 1.0}


def test_streak_uses_consecutive_days_ending_today_or_yesterday():
    today = date(2026, 6, 12)

    assert streak_length({today, today.replace(day=11), today.replace(day=10)}, today) == 3
    assert streak_length({today.replace(day=11), today.replace(day=10)}, today) == 2
    assert streak_length({today.replace(day=9)}, today) == 0


def test_cairo_day_uses_the_cairo_calendar_boundary():
    moment = datetime(2026, 6, 11, 21, 30, tzinfo=datetime_timezone.utc)

    assert cairo_day(moment) == datetime(2026, 6, 12, 0, 30, tzinfo=ZoneInfo("Africa/Cairo")).date()
