import math


def js_round(value: float) -> int:
    """JavaScript Math.round: halves round up (Python's round() rounds to even)."""
    return math.floor(value + 0.5)
