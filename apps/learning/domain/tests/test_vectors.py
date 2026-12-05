"""Vectors in tests/vectors/ come from the reference functions (tools/extract_vectors.ts)."""

import json
import re
from datetime import datetime
from pathlib import Path

import pytest

from apps.learning.domain import (
    Attempt,
    bkt,
    derive_objective,
    exam_readiness,
    learning_gain,
    learning_path,
    next_review_interval,
    qms_counts,
    target_difficulty,
)

VECTORS = Path(__file__).resolve().parents[4] / "tests" / "vectors"


def load(name):
    return json.loads((VECTORS / f"{name}.json").read_text(encoding="utf-8"))


def ts(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def iso(dt):
    return (
        None
        if dt is None
        else dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"
    )


def assert_same(actual, expected):
    if isinstance(expected, float) or isinstance(actual, float):
        assert actual == pytest.approx(expected, rel=1e-12, abs=1e-12)
    elif isinstance(expected, dict):
        assert set(actual) == set(expected)
        for key in expected:
            assert_same(actual[key], expected[key])
    elif isinstance(expected, list):
        assert len(actual) == len(expected)
        for a, e in zip(actual, expected):
            assert_same(a, e)
    else:
        assert actual == expected


def test_bkt():
    for case in load("bkt"):
        assert_same(
            bkt(case["input"]["prior"], case["input"]["correct"]), case["expected"]
        )


def attempt(raw):
    return Attempt(
        is_correct=raw["is_correct"],
        objective_id=raw["objective_id"],
        occurred_at=ts(raw["occurred_at"]),
        assisted=raw["assisted"],
        family_id=raw["family_id"],
    )


def test_derive_objective():
    for case in load("derive_objective"):
        i = case["input"]
        result = derive_objective(
            [attempt(a) for a in i["attempts"]], i["objective_id"], now=ts(i["now"])
        )
        result["last_evidence_at"] = iso(result["last_evidence_at"])
        expected = case["expected"]
        assert_same({k: result[k] for k in expected}, expected)


def test_qms_counts():
    for case in load("qms_counts"):
        args = case["input"]
        if "error" in case:
            with pytest.raises(ValueError):
                qms_counts(**args)
        else:
            assert_same(qms_counts(**args), case["expected"])


def test_target_difficulty():
    for case in load("target_difficulty"):
        state = case["input"]
        assert target_difficulty(state) == case["expected"]


def test_next_review_interval():
    for case in load("next_review_interval"):
        i = case["input"]
        assert (
            next_review_interval(i["previous"], i["rating"], i["picked_correctly"])
            == case["expected"]
        )


def test_learning_gain():
    for case in load("learning_gain"):
        i = case["input"]
        attempts = [(a["learner_id"], attempt(a)) for a in i["attempts"]]
        assert_same(learning_gain(attempts, i["minimum_group"]), case["expected"])


def test_exam_readiness():
    for case in load("exam_readiness"):
        i = case["input"]
        result = exam_readiness(
            i["exams"], i["states"], i["objectives"], now=ts(i["now"])
        )
        assert_same(result, case["expected"])


def test_learning_path():
    for case in load("learning_path"):
        result = learning_path(**case["input"])
        assert_same(result, case["expected"])


def test_exam_vectors_cover_math_round_half_up_boundaries():
    first = load("exam_readiness")[0]["expected"]
    assert [
        (e["about"], e["assessed_share"], e["suggested_minutes_per_day"]) for e in first
    ] == [
        (45, 100, 10),
        (20, 13, 10),
        (45, 38, 15),
    ]
    assert (
        round(8.5) == 8 and round(12.5) == 12
    )  # Python would differ from the reference


def test_vectors_are_not_trivial():
    names = [p.stem for p in VECTORS.glob("*.json")]
    assert len(names) == 8
    assert sum(len(load(n)) for n in names) > 100


def test_domain_has_no_django_and_no_forbidden_inputs():
    root = Path(__file__).resolve().parents[1]
    for path in root.glob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert "django" not in text.lower(), path.name
        assert not re.search(
            r"elapsed|answer_text|explanation|\bemail\b", text, re.I
        ), path.name
