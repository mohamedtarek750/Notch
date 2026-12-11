"""Versioned, bounded teaching primitives with deterministic data-only bindings."""

import math
import re

MAX_PRIMITIVES = 6
MAX_VARIABLES = 12
MAX_BINDINGS = 12
MAX_ITEMS = 12
MAX_EXPRESSION_INSTRUCTIONS = 32
MAX_EXPRESSION_STACK = 16
# Reveal order runs 0..MAX_REVEAL; a canvas without `reveal` fields shows every component at once.
MAX_REVEAL = 5
MAX_CODE_LINES = 12
MAX_SHAPES = 8
MAX_ARROWS = 12
DIAGRAM_COLUMNS = 6
DIAGRAM_ROWS = 4
SHAPES = ("box", "circle", "note")
_BINARY = {
    "add", "subtract", "multiply", "divide", "min", "max",
    "less_than", "less_than_or_equal", "greater_than", "greater_than_or_equal", "equal",
}
_UNARY = {"absolute", "negate"}


def _label(value, maximum=160):
    return isinstance(value, str) and 1 <= len(value.strip()) <= maximum


def _identifier(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,47}", value) is not None


def _number(value):
    return type(value) in (int, float) and math.isfinite(value) and abs(value) <= 10000


def _record(value):
    return isinstance(value, dict)


def _cell(value):
    return _number(value) or _label(value)


def _keys(value, keys):
    return isinstance(value, dict) and set(value) == set(keys)


def _evaluate(expression, resolve):
    if not isinstance(expression, list) or not 1 <= len(expression) <= MAX_EXPRESSION_INSTRUCTIONS:
        return None
    stack = []
    for instruction in expression:
        if not isinstance(instruction, dict) or not isinstance(instruction.get("op"), str):
            return None
        operation = instruction["op"]
        if operation == "constant":
            if not _keys(instruction, ("op", "value")) or not _number(instruction["value"]):
                return None
            stack.append(instruction["value"])
        elif operation == "variable":
            if not _keys(instruction, ("op", "id")) or not _identifier(instruction["id"]):
                return None
            value = resolve(instruction["id"])
            if value is None:
                return None
            stack.append(value)
        elif operation in _UNARY:
            if not _keys(instruction, ("op",)) or not stack:
                return None
            value = stack.pop()
            if type(value) not in (int, float):
                return None
            stack.append(abs(value) if operation == "absolute" else -value)
        else:
            if not _keys(instruction, ("op",)) or operation not in _BINARY or len(stack) < 2:
                return None
            right, left = stack.pop(), stack.pop()
            if type(left) not in (int, float) or type(right) not in (int, float):
                return None
            if operation == "add":
                result = left + right
            elif operation == "subtract":
                result = left - right
            elif operation == "multiply":
                result = left * right
            elif operation == "divide":
                if right == 0:
                    return None
                result = left / right
            elif operation == "min":
                result = min(left, right)
            elif operation == "max":
                result = max(left, right)
            elif operation == "less_than":
                result = left < right
            elif operation == "less_than_or_equal":
                result = left <= right
            elif operation == "greater_than":
                result = left > right
            elif operation == "greater_than_or_equal":
                result = left >= right
            else:
                result = left == right
            stack.append(result)
        if len(stack) > MAX_EXPRESSION_STACK or any(type(value) in (int, float) and not _number(value) for value in stack):
            return None
    return stack[0] if len(stack) == 1 else None


def _resolve_variables(variables, primitives):
    if not isinstance(variables, list) or not 1 <= len(variables) <= MAX_VARIABLES:
        return None
    by_id = {}
    for variable in variables:
        if not isinstance(variable, dict) or not _identifier(variable.get("id")) or variable["id"] in by_id:
            return None
        if variable.get("kind") in ("input", "constant"):
            if not _keys(variable, ("id", "kind", "value")) or not _number(variable["value"]):
                return None
        elif variable.get("kind") == "derived":
            if (not _keys(variable, ("id", "kind", "expression"))
                    or not isinstance(variable["expression"], list)
                    or not 1 <= len(variable["expression"]) <= MAX_EXPRESSION_INSTRUCTIONS):
                return None
        else:
            return None
        by_id[variable["id"]] = variable

    input_ids = set()
    for primitive in primitives:
        if primitive["kind"] != "slider":
            continue
        variable_id = primitive.get("variable_id")
        variable = by_id.get(variable_id)
        minimum, maximum, step, value = (primitive[key] for key in ("min", "max", "step", "value"))
        steps = (value - minimum) / step
        if (not _identifier(variable_id) or not variable or variable["kind"] != "input" or variable_id in input_ids
                or variable["value"] != value or not minimum < maximum or step <= 0 or step > maximum - minimum
                or (maximum - minimum) / step > 100 or not math.isclose(steps, round(steps), rel_tol=0, abs_tol=1e-8)):
            return None
        input_ids.add(variable_id)
    if any(variable["kind"] == "input" and variable["id"] not in input_ids for variable in variables):
        return None

    values, resolving = {}, set()

    def resolve(variable_id):
        if variable_id in values:
            return values[variable_id]
        variable = by_id.get(variable_id)
        if not variable or variable_id in resolving:
            return None
        resolving.add(variable_id)
        value = (_evaluate(variable["expression"], resolve) if variable["kind"] == "derived"
                 else variable["value"])
        resolving.remove(variable_id)
        if type(value) not in (int, float) or not _number(value):
            return None
        values[variable_id] = value
        return value

    if any(resolve(variable["id"]) is None for variable in variables):
        return None
    return values


def _formatted(value):
    rounded = float(format(value, ".6g"))
    if abs(rounded) >= 1e-6 or rounded == 0:
        return format(rounded, ".15f").rstrip("0").rstrip(".")
    mantissa, exponent = format(rounded, ".6g").split("e")
    return f"{mantissa.rstrip('0').rstrip('.')}e{int(exponent)}"


def _apply_bindings(canvas, values):
    primitives = [dict(primitive) for primitive in canvas["primitives"]]
    by_id = {primitive["id"]: primitive for primitive in primitives}
    seen = set()

    def calculate(expression, expected=(int, float)):
        value = _evaluate(expression, lambda variable_id: values.get(variable_id))
        return value if type(value) in expected else None

    for binding in canvas["bindings"]:
        if not isinstance(binding, dict):
            return None
        component_id, target = binding.get("component_id"), binding.get("target")
        primitive = by_id.get(component_id)
        key = (component_id, target)
        if not primitive or key in seen:
            return None
        seen.add(key)

        if target == "expression":
            if primitive["kind"] != "expression" or not _keys(binding, ("component_id", "target", "segments")):
                return None
            segments = binding["segments"]
            if not isinstance(segments, list) or not 1 <= len(segments) <= 16:
                return None
            output = ""
            for segment in segments:
                if not isinstance(segment, dict):
                    return None
                if _keys(segment, ("text",)) and _label(segment["text"], 80):
                    output += segment["text"]
                elif _keys(segment, ("variable",)) and _identifier(segment["variable"]):
                    value = values.get(segment["variable"])
                    if type(value) not in (int, float):
                        return None
                    output += _formatted(value)
                elif _keys(segment, ("expression",)):
                    value = calculate(segment["expression"])
                    if value is None:
                        return None
                    output += _formatted(value)
                else:
                    return None
                if len(output) > 160:
                    return None
            if not _label(output):
                return None
            primitive["expression"] = output
        elif target == "points":
            if primitive["kind"] != "plot" or not _keys(binding, ("component_id", "target", "points")):
                return None
            points = binding["points"]
            if not isinstance(points, list) or not 2 <= len(points) <= MAX_ITEMS:
                return None
            output = []
            for point in points:
                if not _keys(point, ("x", "y")):
                    return None
                x, y = calculate(point["x"]), calculate(point["y"])
                if x is None or y is None:
                    return None
                output.append([x, y])
            primitive["points"] = output
        elif target == "rows":
            if (primitive["kind"] not in ("table", "matrix")
                    or not _keys(binding, ("component_id", "target", "rows"))):
                return None
            rows = binding["rows"]
            if not isinstance(rows, list) or not 1 <= len(rows) <= 8:
                return None
            output = []
            for row in rows:
                if not isinstance(row, list) or not 1 <= len(row) <= 8 or (output and len(row) != len(output[0])):
                    return None
                cells = []
                for item in row:
                    value = item
                    if isinstance(item, dict):
                        if not _keys(item, ("expression",)):
                            return None
                        value = calculate(item["expression"])
                    if not _cell(value):
                        return None
                    cells.append(value)
                output.append(cells)
            primitive["rows"] = output
        elif target == "values":
            if primitive["kind"] != "array" or not _keys(binding, ("component_id", "target", "values")):
                return None
            items = binding["values"]
            if not isinstance(items, list) or not 1 <= len(items) <= MAX_ITEMS:
                return None
            output = []
            for item in items:
                value = item
                if isinstance(item, dict):
                    if not _keys(item, ("expression",)):
                        return None
                    value = calculate(item["expression"])
                if not _cell(value):
                    return None
                output.append(value)
            primitive["values"] = output
        elif target == "highlighted":
            if not _keys(binding, ("component_id", "target", "expression")):
                return None
            value = calculate(binding["expression"], (bool,))
            if type(value) is not bool:
                return None
            primitive["highlighted"] = value
        else:
            return None
    return {**canvas, "primitives": primitives}


def _valid_diagram(shapes, arrows):
    """A whiteboard: labelled shapes on a small grid (one per cell) joined by arrows between shape indexes."""
    if (not isinstance(shapes, list) or not 1 <= len(shapes) <= MAX_SHAPES
            or not isinstance(arrows, list) or len(arrows) > MAX_ARROWS):
        return False
    cells = set()
    for shape in shapes:
        if (not isinstance(shape, dict) or set(shape) != {"shape", "label", "x", "y"} or shape["shape"] not in SHAPES
                or not _label(shape["label"], 60)
                or type(shape["x"]) is not int or not 0 <= shape["x"] < DIAGRAM_COLUMNS
                or type(shape["y"]) is not int or not 0 <= shape["y"] < DIAGRAM_ROWS
                or (shape["x"], shape["y"]) in cells):
            return False
        cells.add((shape["x"], shape["y"]))
    return all(isinstance(arrow, list) and len(arrow) == 2 and arrow[0] != arrow[1]
               and all(type(index) is int and 0 <= index < len(shapes) for index in arrow) for arrow in arrows)


def last_reveal_step(canvas):
    """The highest reveal step a composable canvas uses; 0 when everything shows at once."""
    if not isinstance(canvas, dict) or canvas.get("kind") != "composable":
        return 0
    return max([part["reveal"] for part in canvas.get("primitives", [])
                if isinstance(part, dict) and type(part.get("reveal")) is int] or [0])


def _valid(primitive):
    if (not isinstance(primitive, dict) or not _identifier(primitive.get("id"))
            or not _label(primitive.get("title"))):
        return False
    kind = primitive.get("kind")
    fields = {
        "expression": {"expression"},
        "plot": {"points"},
        "graph": {"nodes", "edges"},
        "array": {"values"},
        "table": {"rows"},
        "matrix": {"rows"},
        "slider": {"min", "max", "step", "value"},
        "code": {"lines"},
        "diagram": {"shapes", "arrows"},
    }.get(kind)
    if fields is None:
        return False
    allowed = {"id", "title", "kind", "evidence_ids", *fields}
    if "highlighted" in primitive:
        allowed.add("highlighted")
        if type(primitive["highlighted"]) is not bool:
            return False
    if "reveal" in primitive:
        allowed.add("reveal")
        if type(primitive["reveal"]) is not int or not 0 <= primitive["reveal"] <= MAX_REVEAL:
            return False
    if "note" in primitive:
        allowed.add("note")
        if not _label(primitive["note"]):
            return False
    if kind == "slider" and "variable_id" in primitive:
        allowed.add("variable_id")
        if not _identifier(primitive["variable_id"]):
            return False
    if set(primitive) != allowed:
        return False
    if kind == "expression":
        return _label(primitive["expression"])
    if kind == "plot":
        points = primitive["points"]
        return isinstance(points, list) and 2 <= len(points) <= MAX_ITEMS and all(
            isinstance(point, list) and len(point) == 2 and all(_number(value) for value in point) for point in points)
    if kind == "graph":
        nodes, edges = primitive["nodes"], primitive["edges"]
        return (isinstance(nodes, list) and 1 <= len(nodes) <= MAX_ITEMS and all(_label(node) for node in nodes)
                and isinstance(edges, list) and len(edges) <= MAX_ITEMS * 2
                and all(isinstance(edge, list) and len(edge) == 2 and all(
                    type(index) is int and 0 <= index < len(nodes) for index in edge) for edge in edges))
    if kind == "array":
        values = primitive["values"]
        return isinstance(values, list) and 1 <= len(values) <= MAX_ITEMS and all(_cell(value) for value in values)
    if kind == "code":
        lines = primitive["lines"]
        return (isinstance(lines, list) and 1 <= len(lines) <= MAX_CODE_LINES
                and all(isinstance(line, str) and len(line) <= 160 for line in lines)
                and any(line.strip() for line in lines))
    if kind == "diagram":
        return _valid_diagram(primitive["shapes"], primitive["arrows"])
    if kind in ("table", "matrix"):
        rows = primitive["rows"]
        return (isinstance(rows, list) and 1 <= len(rows) <= 8
                and all(isinstance(row, list) and 1 <= len(row) <= 8 and len(row) == len(rows[0])
                        and all(_cell(value) for value in row) for row in rows))
    minimum, maximum, step, value = (primitive[key] for key in ("min", "max", "step", "value"))
    steps = (value - minimum) / step if all(_number(item) for item in (minimum, maximum, step, value)) and step > 0 else None
    return (all(_number(item) for item in (minimum, maximum, step, value))
            and minimum < maximum and 0 < step <= maximum - minimum and minimum <= value <= maximum
            and (maximum - minimum) / step <= 100
            and steps is not None and math.isclose(steps, round(steps), rel_tol=0, abs_tol=1e-8))


def validated_canvas(candidate, citations):
    """Reject unknown shapes, uncited components and excessive parameters deterministically."""
    if not isinstance(candidate, dict) or candidate.get("kind") != "composable":
        return None
    allowed = {"kind", "version", "primitives", "active", "variables", "bindings"}
    if set(candidate) - allowed or not {"kind", "version", "primitives", "active"} <= set(candidate):
        return None
    if type(candidate["version"]) is not int or candidate["version"] != 2:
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

    has_variables, has_bindings = "variables" in candidate, "bindings" in candidate
    if has_variables != has_bindings:
        return None
    if not has_variables:
        if any("variable_id" in part for part in parts):
            return None
        return candidate
    variables, bindings = candidate["variables"], candidate["bindings"]
    if (not isinstance(variables, list) or not 1 <= len(variables) <= MAX_VARIABLES
            or not isinstance(bindings, list) or not 1 <= len(bindings) <= MAX_BINDINGS):
        return None
    values = _resolve_variables(variables, parts)
    if values is None:
        return None
    return _apply_bindings(candidate, values)


def apply_canvas_interaction(canvas, component_id, value):
    """Apply one committed slider value and recompute every dependent primitive locally."""
    if not isinstance(canvas, dict) or not isinstance(component_id, str) or not _number(value):
        return None
    parts = canvas.get("primitives")
    citations = set()
    if isinstance(parts, list):
        for part in parts:
            if isinstance(part, dict) and isinstance(part.get("evidence_ids"), list):
                citations.update(ref for ref in part["evidence_ids"] if isinstance(ref, str))
    validated = validated_canvas(canvas, citations)
    if validated is None:
        return None
    slider = next((part for part in validated["primitives"]
                   if part["id"] == component_id and part["kind"] == "slider"), None)
    if (slider is None or value < slider["min"] or value > slider["max"]
            or not math.isclose((value - slider["min"]) / slider["step"],
                                round((value - slider["min"]) / slider["step"]), rel_tol=0, abs_tol=1e-8)):
        return None
    primitives = [{**part, "value": value} if part["id"] == component_id else dict(part)
                  for part in validated["primitives"]]
    updated = {**validated, "primitives": primitives}
    if "variables" not in validated:
        return updated
    variable_id = slider.get("variable_id")
    variables = [{**variable, "value": value}
                 if variable["id"] == variable_id and variable["kind"] == "input" else variable
                 for variable in validated["variables"]]
    values = _resolve_variables(variables, primitives)
    return _apply_bindings({**updated, "variables": variables}, values) if values is not None else None


def set_slider(canvas, component_id, value):
    """Backward-compatible name for the validated renderer interaction."""
    return apply_canvas_interaction(canvas, component_id, value)
