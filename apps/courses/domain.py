"""Pure domain logic for the academic catalog (no Django imports)."""

import math
import re
import secrets
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

FINISHED_SHARE: float = 0.7

_WORD_RE = re.compile(r"[A-Za-z0-9]+")


@dataclass(frozen=True)
class Standing:
    assessable: int = 0
    percent: int | None = None
    finished: bool = False


def compute_standing(assessable: int, secure: int) -> Standing:
    """Port of reference catalog.ts standing calculation (JS Math.round parity)."""
    if assessable <= 0:
        return Standing(assessable=0, percent=None, finished=False)
    percent = math.floor((100 * secure) / assessable + 0.5)
    finished = (secure / assessable) >= FINISHED_SHARE
    return Standing(assessable=assessable, percent=percent, finished=finished)


def _coerce_standing(entry: Standing | Mapping[str, Any]) -> Standing:
    if isinstance(entry, Standing):
        return entry
    assessable = int(entry.get("assessable", 0))
    if "finished" in entry and "percent" in entry:
        return Standing(
            assessable=assessable,
            percent=entry["percent"],
            finished=bool(entry["finished"]),
        )
    secure = int(entry.get("secure", 0))
    return compute_standing(assessable, secure)


def locked_courses(
    course_prerequisites: Mapping[str, Sequence[str]],
    standing: Mapping[str, Standing | Mapping[str, Any]] | None = None,
    unlocked: Collection[str] | None = None,
) -> set[str]:
    """Courses blocked by an unfinished assessable prerequisite (unless unlocked)."""
    if not standing:
        return set()
    normalized = {cid: _coerce_standing(val) for cid, val in standing.items()}
    unlocked_ids = set(unlocked or ())
    locked: set[str] = set()
    for course_id, prereqs in course_prerequisites.items():
        if not course_id or course_id in unlocked_ids:
            continue
        waiting = any(
            (s := normalized.get(pid)) is not None and s.assessable > 0 and not s.finished
            for pid in prereqs
        )
        if waiting:
            locked.add(course_id)
    return locked


def has_loop(links: Mapping[str, Sequence[str]]) -> bool:
    """Return True if the directed prerequisite graph contains any cycle."""
    # 0 = unvisited, 1 = visiting (on current stack), 2 = verified acyclic
    state: dict[str, int] = {}
    for start in links:
        if state.get(start, 0) != 0:
            continue
        stack: list[tuple[str, int]] = [(start, 0)]
        state[start] = 1
        while stack:
            node, idx = stack[-1]
            neighbors = links.get(node, ())
            if idx < len(neighbors):
                stack[-1] = (node, idx + 1)
                nxt = neighbors[idx]
                nxt_state = state.get(nxt, 0)
                if nxt_state == 1:
                    return True
                if nxt_state == 0:
                    state[nxt] = 1
                    stack.append((nxt, 0))
            else:
                state[node] = 2
                stack.pop()
    return False


def derive_course_code(en_title: str, *, suffix_hex: str | None = None) -> str:
    """Derive a default course code from the English title (catalog.ts:488-497)."""
    words = _WORD_RE.findall(en_title)
    prefix = "".join(word[0] for word in words)[:8].upper() or "COURSE"
    suffix = (suffix_hex if suffix_hex is not None else secrets.token_hex(2)).upper()
    return f"{prefix}-{suffix}"


def titles_conflict(
    existing_ar: str,
    existing_en: str,
    candidate_ar: str,
    candidate_en: str,
) -> bool:
    """Match on either en or ar, case-insensitive and trimmed (CEO ruling 6)."""
    return (
        existing_en.strip().lower() == candidate_en.strip().lower()
        or existing_ar.strip().lower() == candidate_ar.strip().lower()
    )
