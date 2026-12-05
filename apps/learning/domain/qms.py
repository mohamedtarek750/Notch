def qms_counts(eligible: int, assessed: int, attaining: int) -> dict:
    if (
        eligible < 0
        or assessed < 0
        or attaining < 0
        or assessed > eligible
        or attaining > assessed
    ):
        raise ValueError("INVALID_INPUT")
    return {
        "eligible": eligible,
        "assessed": assessed,
        "attaining": attaining,
        "attainment": (100 * attaining) / assessed if assessed else None,
        "coverage": (100 * assessed) / eligible if eligible else None,
    }
