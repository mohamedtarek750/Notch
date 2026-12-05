def bkt(
    prior: float,
    correct: bool,
    slip: float = 0.1,
    guess: float = 0.2,
    learn: float = 0.15,
) -> float:
    """One Bayesian knowledge tracing step; returns the new probability of mastery."""
    p = max(0.001, min(0.999, prior))
    if correct:
        posterior = (p * (1 - slip)) / (p * (1 - slip) + (1 - p) * guess)
    else:
        posterior = (p * slip) / (p * slip + (1 - p) * (1 - guess))
    return posterior + (1 - posterior) * learn
