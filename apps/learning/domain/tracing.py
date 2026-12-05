"""Model boundary for estimating mastery from eligible evidence."""

from collections.abc import Sequence
from typing import NamedTuple, Protocol

from .bkt import bkt
from .rounding import js_round


class TraceEstimate(NamedTuple):
    mastery_probability: float
    model_version: str


class Tracer(Protocol):
    def __call__(self, outcomes: Sequence[bool], /) -> TraceEstimate: ...


def baseline_trace(outcomes: Sequence[bool]) -> TraceEstimate:
    """Retain the existing BKT comparator while model selection remains open."""
    probability = 0.2
    for correct in outcomes:
        probability = bkt(probability, correct)
    return TraceEstimate(js_round(probability * 10000) / 10000, "BKT-comparator-v1")
