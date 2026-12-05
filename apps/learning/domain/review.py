def next_review_interval(
    previous: float, rating: str, picked_correctly: bool | None
) -> float:
    """Next review interval in days. A wrong pick overrides an optimistic self-rating."""
    if picked_correctly is False or rating == "hard":
        return 1
    nxt = max(4, previous * 3) if rating == "easy" else max(2, previous * 2)
    return min(60, nxt)
