"""Django's re-run of the reference `checkItem` rules (question-bank.ts) on engine-written
question drafts (D34). Pure: the caller supplies the approved evidence ids."""

import re

OPTION_ID = re.compile(r"[a-z][a-z0-9_-]{0,20}")


def check_item(item: dict, plan: dict, approved_evidence: set[str]) -> str | None:
    """None when the drafted item passes, else the reference reason code."""
    if item.get("kind") != plan.get("kind") or item.get("difficulty") != plan.get("difficulty"):
        return "plan_mismatch"
    cited = item.get("evidenceIds") or []
    if not cited or any(i not in approved_evidence for i in cited):
        return "invalid_citation"
    ids = [o.get("id") for o in item.get("options") or [] if isinstance(o, dict)]
    if len(set(ids)) != len(ids):
        return "duplicate_option"
    if item.get("kind") not in ("choice", "critique", "transfer"):  # D18: no open items
        return "invalid_key"
    if len(ids) < 2 or item.get("key") not in ids or not all(isinstance(i, str) and OPTION_ID.fullmatch(i) for i in ids):
        return "invalid_key"
    if item.get("kind") == "critique" and not item.get("steps"):
        return "missing_steps"
    return None
