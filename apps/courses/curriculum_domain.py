"""Academic consistency of an official curriculum draft. Pure: no Django imports.

`curriculum_issues` never changes the draft. It reports every problem as a reviewable issue so
nothing is silently discarded; the admin corrects the draft and publishes only when no error
remains (warnings need an explicit acknowledgement). Course links to platform courses are
never inferred from a shared code: an unlinked match is only suggested.
"""

from collections.abc import Iterable, Mapping
from typing import Any

ERROR = "error"
WARNING = "warning"


def issue(severity: str, code: str, path: str, message: str) -> dict[str, str]:
    return {"severity": severity, "code": code, "path": path, "message": message}


def placed_courses(content: Mapping[str, Any]) -> list[tuple[str, tuple[int, int], dict[str, Any]]]:
    """Every course with its JSON path and its position (level, term order; non-term items last)."""
    out = []
    for li, level in enumerate(content.get("levels", [])):
        number = level.get("level", li + 1)
        terms = level.get("terms", [])
        for ti, term in enumerate(terms):
            for ci, course in enumerate(term.get("courses", [])):
                out.append((f"levels[{li}].terms[{ti}].courses[{ci}]", (number, ti), course))
        for ci, course in enumerate(level.get("courses", [])):
            out.append((f"levels[{li}].courses[{ci}]", (number, len(terms)), course))
    return out


def find_cycle(links: Mapping[str, Iterable[str]]) -> list[str] | None:
    """One prerequisite cycle as a closed path of codes, or None."""
    state: dict[str, int] = {}
    for start in sorted(links):
        if state.get(start):
            continue
        stack = [(start, iter(sorted(links.get(start, ()))))]
        path = [start]
        state[start] = 1
        while stack:
            node, children = stack[-1]
            child = next(children, None)
            if child is None:
                state[node] = 2
                stack.pop()
                path.pop()
            elif state.get(child) == 1:
                return path[path.index(child):] + [child]
            elif not state.get(child) and child in links:
                state[child] = 1
                stack.append((child, iter(sorted(links.get(child, ())))))
                path.append(child)
    return None


def curriculum_issues(
    content: Mapping[str, Any],
    platform_courses: Mapping[str, Mapping[str, Any]] | None = None,
) -> list[dict[str, str]]:
    """Issues for one draft. `platform_courses`: course_id -> {"code", "majorId"} of existing courses."""
    platform_courses = platform_courses or {}
    issues: list[dict[str, str]] = []
    major_id = content.get("majorId")

    seen_levels: set[int] = set()
    for li, level in enumerate(content.get("levels", [])):
        number = level.get("level")
        if number in seen_levels:
            issues.append(issue(ERROR, "duplicate_level", f"levels[{li}]", f"Level {number} appears more than once."))
        seen_levels.add(number)
        if not level.get("terms") and not level.get("courses"):
            issues.append(issue(ERROR, "empty_level", f"levels[{li}]", f"Level {number} has no courses."))
        labels: set[str] = set()
        for ti, term in enumerate(level.get("terms", [])):
            label = term.get("label", "").strip().lower()
            if label in labels:
                issues.append(issue(ERROR, "duplicate_term", f"levels[{li}].terms[{ti}]",
                                    f"Semester {term.get('label')!r} appears twice in level {number}."))
            labels.add(label)
            if not term.get("courses"):
                issues.append(issue(ERROR, "empty_term", f"levels[{li}].terms[{ti}]",
                                    f"Semester {term.get('label')!r} of level {number} has no courses."))

    placed = placed_courses(content)
    position: dict[str, tuple[int, int]] = {}
    links: dict[str, list[str]] = {}
    for path, where, course in placed:
        code = course["code"].strip().upper()
        if code in position:
            issues.append(issue(ERROR, "duplicate_code", path, f"Course code {course['code']} appears more than once."))
            continue
        position[code] = where
        links[code] = [p.strip().upper() for p in course.get("prerequisites", [])]

    groups = {g["code"].strip().upper(): g for g in content.get("electiveGroups", [])}
    option_codes: set[str] = set()
    for gi, group in enumerate(content.get("electiveGroups", [])):
        path = f"electiveGroups[{gi}]"
        options = group.get("options", [])
        if not options:
            issues.append(issue(ERROR, "empty_elective_group", path, f"Elective group {group['code']} lists no options."))
        select = group.get("select")
        if select is not None and not 1 <= select <= max(len(options), 1):
            issues.append(issue(ERROR, "invalid_elective_select", path,
                                f"Elective group {group['code']} requires {select} of {len(options)} options."))
        if select is None:
            issues.append(issue(WARNING, "elective_select_unstated", path,
                                f"The source does not state how many options of {group['code']} are required."))
        codes = [o["code"].strip().upper() for o in options]
        for code in {c for c in codes if codes.count(c) > 1}:
            issues.append(issue(WARNING, "duplicate_elective_option", path, f"Option {code} is listed twice in {group['code']}."))
        option_codes.update(codes)
        if group["code"].strip().upper() not in position:
            issues.append(issue(WARNING, "unused_elective_group", path,
                                f"Elective group {group['code']} is not placed in any semester."))

    for path, _, course in placed:
        code = course["code"].strip().upper()
        if course.get("kind") == "elective" and code not in groups:
            issues.append(issue(ERROR, "elective_without_group", path,
                                f"Elective slot {course['code']} has no elective group listing its options."))
        for prereq in [p.strip().upper() for p in course.get("prerequisites", [])]:
            if prereq == code:
                issues.append(issue(ERROR, "self_prerequisite", path, f"{course['code']} lists itself as a prerequisite."))
            elif prereq not in position and prereq not in option_codes:
                issues.append(issue(WARNING, "unresolved_prerequisite", path,
                                    f"Prerequisite {prereq} of {course['code']} is not part of this curriculum."))
            elif prereq in position and position[prereq] >= position[code]:
                issues.append(issue(WARNING, "prerequisite_not_earlier", path,
                                    f"Prerequisite {prereq} is not placed before {course['code']}."))

    # Self-prerequisites are reported above; a cycle needs two or more courses.
    cycle = find_cycle({code: [p for p in reqs if p in links and p != code] for code, reqs in links.items()})
    if cycle:
        issues.append(issue(ERROR, "prerequisite_cycle", "levels",
                            "Prerequisite cycle (each course requires the next): " + " -> ".join(cycle) + "."))

    linked: dict[str, str] = {}
    entries = [(path, c) for path, _, c in placed]
    entries += [
        (f"electiveGroups[{gi}].options[{oi}]", option)
        for gi, group in enumerate(content.get("electiveGroups", []))
        for oi, option in enumerate(group.get("options", []))
    ]
    by_code: dict[str, list[str]] = {}
    for course_id, info in platform_courses.items():
        if info.get("majorId") == major_id and info.get("code"):
            by_code.setdefault(str(info["code"]).strip().upper(), []).append(course_id)
    for path, entry in entries:
        code = entry["code"].strip().upper()
        course_id = entry.get("courseId")
        if course_id is None:
            if by_code.get(code):
                issues.append(issue(WARNING, "unlinked_existing_course", path,
                                    f"{entry['code']} has the same code as an existing course; link it explicitly if it is the same course."))
            continue
        info = platform_courses.get(course_id)
        if info is None:
            issues.append(issue(ERROR, "unknown_course_link", path, f"{entry['code']} is linked to a course that does not exist."))
            continue
        if linked.get(course_id, code) != code:
            issues.append(issue(ERROR, "duplicate_course_link", path,
                                f"{entry['code']} and {linked[course_id]} are linked to the same course."))
        linked.setdefault(course_id, code)
        if str(info.get("code") or "").strip().upper() != code:
            issues.append(issue(WARNING, "course_link_code_mismatch", path,
                                f"{entry['code']} is linked to a course with code {info.get('code')}."))
    return issues


def blocking(issues: Iterable[Mapping[str, str]]) -> list[str]:
    return sorted({i["code"] for i in issues if i["severity"] == ERROR})


def warnings(issues: Iterable[Mapping[str, str]]) -> list[str]:
    return sorted({i["code"] for i in issues if i["severity"] == WARNING})
