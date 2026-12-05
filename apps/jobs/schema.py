"""JSON Schema per engine job kind (engine-payloads.md), shared with the engine.

The schema files live in engine/schemas and are the single source; this module and
engine/src/schemas.ts implement the same small subset of JSON Schema, so no validator
dependency is needed. A schema that uses any other keyword is refused by the tests.
Pure Python, no Django imports.
"""

import json
import re
from functools import cache
from pathlib import Path

SCHEMA_DIR = Path(__file__).resolve().parents[2] / "engine" / "schemas"
KINDS = ("tutor_answer", "question_draft", "slide_ocr", "prerequisite_extract", "build_request", "material_import")
ANNOTATIONS = {"$schema", "$id", "title", "description"}
KEYWORDS = {"type", "properties", "required", "additionalProperties", "items", "enum", "const", "anyOf",
            "minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "pattern"}
TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


class SchemaError(ValueError):
    pass


@cache
def load(kind: str, part: str) -> dict:
    if kind not in KINDS or part not in ("payload", "result"):
        raise SchemaError(f"unknown job kind {kind!r}")
    return json.loads((SCHEMA_DIR / f"{kind}.{part}.json").read_text(encoding="utf-8"))


def unsupported_keywords(schema: dict) -> set[str]:
    found = set(schema) - KEYWORDS - ANNOTATIONS
    for sub in schema.get("properties", {}).values():
        found |= unsupported_keywords(sub)
    for sub in schema.get("anyOf", []):
        found |= unsupported_keywords(sub)
    if isinstance(schema.get("items"), dict):
        found |= unsupported_keywords(schema["items"])
    return found


def errors(value, schema: dict, path: str = "$") -> list[str]:
    if "anyOf" in schema:
        if not any(not errors(value, sub, path) for sub in schema["anyOf"]):
            return [f"{path}: matches no allowed shape"]
    if "type" in schema:
        types = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(TYPES[t](value) for t in types):
            return [f"{path}: expected {'|'.join(types)}"]
    if "const" in schema and (value != schema["const"] or type(value) is not type(schema["const"])):
        return [f"{path}: must be {schema['const']!r}"]
    if "enum" in schema and value not in schema["enum"]:
        return [f"{path}: not an allowed value"]
    found = []
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0) or len(value) > schema.get("maxLength", len(value)):
            found.append(f"{path}: length out of range")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            found.append(f"{path}: does not match pattern")
    if TYPES["number"](value):
        if value < schema.get("minimum", value) or value > schema.get("maximum", value):
            found.append(f"{path}: out of range")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", len(value)):
            found.append(f"{path}: item count out of range")
        if "items" in schema:
            for index, item in enumerate(value):
                found += errors(item, schema["items"], f"{path}[{index}]")
    if isinstance(value, dict):
        properties = schema.get("properties", {})
        found += [f"{path}.{key}: required" for key in schema.get("required", []) if key not in value]
        if schema.get("additionalProperties", True) is False:
            found += [f"{path}: unexpected key" for key in value if key not in properties]
        for key, sub in properties.items():
            if key in value:
                found += errors(value[key], sub, f"{path}.{key}")
    return found


def _check(kind: str, part: str, value) -> None:
    found = errors(value, load(kind, part))
    if found:
        # Paths and rules only: never echo values (payloads can hold student text).
        raise SchemaError(f"{kind} {part} invalid: " + "; ".join(found[:5]))


def check_payload(kind: str, payload) -> None:
    _check(kind, "payload", payload)


def check_result(kind: str, result) -> None:
    _check(kind, "result", result)
