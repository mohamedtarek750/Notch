"""Versioned, data-only teaching primitives. No generated code or markup is rendered."""

import math

MAX_PRIMITIVES = 6
MAX_ITEMS = 12


def _label(value):
    return isinstance(value, str) and 1 <= len(value.strip()) <= 160


def _number(value):
    return type(value) in (int, float) and math.isfinite(value) and abs(value) <= 10000


def _valid(primitive):
    if not isinstance(primitive, dict) or not _label(primitive.get("id")) or not _label(primitive.get("title")):
        return False
    kind = primitive.get("kind")
    if kind == "expression":
        return set(primitive) == {"id", "title", "kind", "expression", "evidence_ids"} and _label(primitive.get("expression"))
    if kind == "plot":
        points = primitive.get("points")
        return (set(primitive) == {"id", "title", "kind", "points", "evidence_ids"}
                and isinstance(points, list) and 2 <= len(points) <= MAX_ITEMS
                and all(isinstance(p, list) and len(p) == 2 and all(_number(v) for v in p) for p in points))
    if kind == "graph":
        nodes, edges = primitive.get("nodes"), primitive.get("edges")
        return (set(primitive) == {"id", "title", "kind", "nodes", "edges", "evidence_ids"}
                and isinstance(nodes, list) and 1 <= len(nodes) <= MAX_ITEMS and all(_label(n) for n in nodes)
                and isinstance(edges, list) and len(edges) <= MAX_ITEMS * 2
                and all(isinstance(e, list) and len(e) == 2 and all(type(i) is int and 0 <= i < len(nodes) for i in e) for e in edges))
    if kind == "array":
        values = primitive.get("values")
        return (set(primitive) == {"id", "title", "kind", "values", "evidence_ids"}
                and isinstance(values, list) and 1 <= len(values) <= MAX_ITEMS
                and all(_number(v) or _label(v) for v in values))
    if kind in ("table", "matrix"):
        rows = primitive.get("rows")
        return (set(primitive) == {"id", "title", "kind", "rows", "evidence_ids"}
                and isinstance(rows, list) and 1 <= len(rows) <= 8
                and all(isinstance(row, list) and 1 <= len(row) <= 8 and len(row) == len(rows[0])
                        and all(_number(v) or _label(v) for v in row) for row in rows))
    if kind == "slider":
        minimum, maximum, step, value = (primitive.get(key) for key in ("min", "max", "step", "value"))
        steps = (value - minimum) / step if all(_number(v) for v in (minimum, maximum, step, value)) and step > 0 else None
        return (set(primitive) == {"id", "title", "kind", "min", "max", "step", "value", "evidence_ids"}
                and all(_number(v) for v in (minimum, maximum, step, value))
                and minimum < maximum and 0 < step <= maximum - minimum and minimum <= value <= maximum
                and (maximum - minimum) / step <= 100
                and steps is not None and math.isclose(steps, round(steps), rel_tol=0, abs_tol=1e-8))
    return False


def validated_canvas(candidate, citations):
    """Reject unknown shapes, uncited components and excessive parameters deterministically."""
    if not isinstance(candidate, dict) or set(candidate) != {"kind", "version", "primitives", "active"}:
        return None
    if candidate["kind"] != "composable" or type(candidate["version"]) is not int or candidate["version"] != 2:
        return None
    parts = candidate["primitives"]
    if not isinstance(parts, list) or not 1 <= len(parts) <= MAX_PRIMITIVES:
        return None
    if type(candidate["active"]) is not int or not 0 <= candidate["active"] < len(parts):
        return None
    ids = set()
    for part in parts:
        if not _valid(part) or part["id"] in ids:
            return None
        ids.add(part["id"])
        refs = part["evidence_ids"]
        if not isinstance(refs, list) or not refs or not all(isinstance(ref, str) and ref in citations for ref in refs):
            return None
    return candidate


def set_slider(canvas, component_id, value):
    if not canvas or canvas.get("kind") != "composable" or not _number(value):
        return None
    for part in canvas["primitives"]:
        if part["id"] == component_id and part["kind"] == "slider":
            steps = (value - part["min"]) / part["step"]
            if (part["min"] <= value <= part["max"]
                    and math.isclose(steps, round(steps), rel_tol=0, abs_tol=1e-8)):
                updated = {**canvas, "primitives": [{**item, "value": value} if item["id"] == component_id else item
                    for item in canvas["primitives"]]}
                return updated
    return None
