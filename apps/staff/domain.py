"""Reference dashboard risk rules, with the D31 severity and priority mapping."""

from datetime import timedelta

INACTIVE_DAYS = 7
REASON_ORDER = ("stuck", "repeated_diagnosis", "inactive", "not_started")


def risk_summary(courses, last_active, now):
    stuck = [
        objective
        for course in courses
        for objective in course
        if objective["status"] == "developing" and objective["independent_misses"] >= 2
    ]
    repeated = [
        objective
        for course in courses
        for objective in course
        if objective["episodes"] >= 3
    ]
    reasons = []
    for kind, objectives in (("stuck", stuck), ("repeated_diagnosis", repeated)):
        if objectives:
            first = objectives[0]
            reason = {
                "kind": kind,
                "objective_id": first["objective_id"],
                "label": first["label"],
            }
            if kind == "stuck":
                reason["value"] = len(objectives)
            reasons.append(reason)
    if last_active is None:
        reasons.append({"kind": "not_started"})
    elif now - last_active >= timedelta(days=INACTIVE_DAYS):
        reasons.append({"kind": "inactive", "value": (now - last_active).days})
    risk = "at_risk" if stuck or repeated else "watch" if reasons else "none"
    return {
        "risk": risk,
        "reason_code": reasons[0]["kind"] if reasons else None,
        "reasons": reasons,
    }
