import { readFileSync } from "node:fs";

/**
 * Validator for engine/schemas/*.json: the same keyword subset as apps/jobs/schema.py.
 * The engine checks its own result before writing it; Django checks it again before use.
 */
export const KINDS = ["tutor_answer", "question_draft", "slide_ocr", "prerequisite_extract", "build_request", "material_import"] as const;
export type Kind = (typeof KINDS)[number];
type Schema = Record<string, any>;
const cache = new Map<string, Schema>();

export function load(kind: Kind, part: "payload" | "result"): Schema {
  const name = `${kind}.${part}`;
  if (!cache.has(name))
    cache.set(name, JSON.parse(readFileSync(new URL(`../schemas/${name}.json`, import.meta.url), "utf8")));
  return cache.get(name)!;
}

const types: Record<string, (v: unknown) => boolean> = {
  object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === "string",
  integer: Number.isInteger,
  number: (v) => typeof v === "number" && Number.isFinite(v),
  boolean: (v) => typeof v === "boolean",
  null: (v) => v === null,
};

export function errors(value: any, schema: Schema, path = "$"): string[] {
  if (schema.anyOf && !schema.anyOf.some((s: Schema) => !errors(value, s, path).length))
    return [`${path}: matches no allowed shape`];
  if (schema.type) {
    const allowed: string[] = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => types[t](value))) return [`${path}: expected ${allowed.join("|")}`];
  }
  if ("const" in schema && value !== schema.const) return [`${path}: must be ${JSON.stringify(schema.const)}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${path}: not an allowed value`];
  const found: string[] = [];
  if (typeof value === "string") {
    const length = [...value].length; // code points, as Python's len()
    if (length < (schema.minLength ?? 0) || length > (schema.maxLength ?? Infinity)) found.push(`${path}: length out of range`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) found.push(`${path}: does not match pattern`);
  }
  if (typeof value === "number" && (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)))
    found.push(`${path}: out of range`);
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity))
      found.push(`${path}: item count out of range`);
    if (schema.items) value.forEach((item, i) => found.push(...errors(item, schema.items, `${path}[${i}]`)));
  }
  if (types.object(value)) {
    const properties: Schema = schema.properties ?? {};
    for (const key of schema.required ?? []) if (!(key in value)) found.push(`${path}.${key}: required`);
    if (schema.additionalProperties === false)
      for (const key of Object.keys(value)) if (!(key in properties)) found.push(`${path}: unexpected key`);
    for (const [key, sub] of Object.entries(properties))
      if (key in value) found.push(...errors(value[key], sub, `${path}.${key}`));
  }
  return found;
}
