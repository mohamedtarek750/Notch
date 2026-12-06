/** Data-only, cited teaching output. The model chooses; developer code validates and renders. */
export const STRATEGIES = ["direct", "step_by_step", "worked_example", "inquiry", "predict_explain", "experiment", "socratic"] as const;
export const ACTIONS = ["explain", "ask", "investigate", "reflect"] as const;
const KINDS = ["expression", "plot", "graph", "array", "table", "matrix", "slider"];
const text = (v: unknown) => typeof v === "string" && v.trim().length > 0 && v.length <= 160;
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10000;
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).sort().join() === allowed.sort().join();
const cell = (v: unknown) => number(v) || text(v);
const common = {
  id: { type: "string", minLength: 1, maxLength: 160 },
  title: { type: "string", minLength: 1, maxLength: 160 },
  kind: { type: "string", enum: [...KINDS] },
  evidence_ids: { type: "array", minItems: 1, items: { type: "string", minLength: 1, maxLength: 200 } },
};
const boundedNumber = { type: "number", minimum: -10000, maximum: 10000 };
const primitive = (kind: string, properties: Record<string, unknown>, fields: string[]) => ({
  type: "object", additionalProperties: false,
  properties: { ...common, ...properties, kind: { const: kind } },
  required: ["id", "title", "kind", "evidence_ids", ...fields],
});
const cellSchema = { type: ["string", "number"], maxLength: 160, minimum: -10000, maximum: 10000 };
type ValidatedPrimitive = {
  id: string;
  title: string;
  kind: (typeof KINDS)[number];
  evidence_ids: string[];
  [key: string]: unknown;
};
type ValidatedCanvas = { kind: "composable"; version: 2; active: number; primitives: ValidatedPrimitive[] };
type ValidatedTeaching = {
  strategy: (typeof STRATEGIES)[number];
  next_action: (typeof ACTIONS)[number];
  informal_question: string;
  canvas: ValidatedCanvas | null;
};

export const PRIMITIVE_SCHEMA = {
  anyOf: [
    primitive("expression", { expression: { type: "string", minLength: 1, maxLength: 160 } }, ["expression"]),
    primitive("plot", { points: { type: "array", minItems: 2, maxItems: 12, items: {
      type: "array", minItems: 2, maxItems: 2, items: boundedNumber,
    } } }, ["points"]),
    primitive("graph", {
      nodes: { type: "array", minItems: 1, maxItems: 12, items: { type: "string", minLength: 1, maxLength: 160 } },
      edges: { type: "array", maxItems: 24, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "integer", minimum: 0, maximum: 11 } } },
    }, ["nodes", "edges"]),
    primitive("array", { values: { type: "array", minItems: 1, maxItems: 12, items: cellSchema } }, ["values"]),
    ...(["table", "matrix"] as const).map(kind => primitive(kind, { rows: {
      type: "array", minItems: 1, maxItems: 8, items: {
        type: "array", minItems: 1, maxItems: 8, items: cellSchema,
      },
    } }, ["rows"])),
    primitive("slider", {
      min: boundedNumber, max: boundedNumber, step: boundedNumber, value: boundedNumber,
    }, ["min", "max", "step", "value"]),
  ],
};
export const CANVAS_SCHEMA = { type: "object", properties: {
  kind: { const: "composable" }, version: { const: 2 }, active: { type: "integer", minimum: 0, maximum: 5 },
  primitives: { type: "array", minItems: 1, maxItems: 6, items: PRIMITIVE_SCHEMA },
}, additionalProperties: false, required: ["kind", "version", "active", "primitives"] };

export function teachingSchema<T extends { properties: Record<string, unknown>; required: string[] }>(base: T): T {
  return { ...base, properties: { ...base.properties, teaching: {
    type: "object", additionalProperties: false, properties: {
      strategy: { type: "string", enum: [...STRATEGIES] }, nextAction: { type: "string", enum: [...ACTIONS] },
      informalQuestion: { type: "string", maxLength: 500 }, canvas: { anyOf: [{ type: "null" }, CANVAS_SCHEMA] },
    }, required: ["strategy", "nextAction", "informalQuestion", "canvas"],
  } }, required: [...base.required, "teaching"] };
}

export function validateTeaching(value: unknown, authorized: ReadonlySet<string>): ValidatedTeaching | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!keys(v, ["strategy", "nextAction", "informalQuestion", "canvas"]) ||
      !STRATEGIES.includes(v.strategy as typeof STRATEGIES[number]) ||
      !ACTIONS.includes(v.nextAction as typeof ACTIONS[number]) ||
      typeof v.informalQuestion !== "string" || v.informalQuestion.length > 500) return null;
  if (v.canvas === null) return {
    strategy: v.strategy as ValidatedTeaching["strategy"],
    next_action: v.nextAction as ValidatedTeaching["next_action"],
    informal_question: v.informalQuestion, canvas: null,
  };
  if (!v.canvas || typeof v.canvas !== "object" || Array.isArray(v.canvas)) return null;
  const canvas = v.canvas as Record<string, unknown>;
  if (!keys(canvas, ["kind", "version", "active", "primitives"]) || canvas.kind !== "composable" || canvas.version !== 2 ||
      !Array.isArray(canvas.primitives) || canvas.primitives.length < 1 || canvas.primitives.length > 6 ||
      !Number.isInteger(canvas.active) || (canvas.active as number) < 0 || (canvas.active as number) >= canvas.primitives.length) return null;
  const ids = new Set<string>();
  const primitives: ValidatedPrimitive[] = [];
  for (const raw of canvas.primitives) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const p = raw as Record<string, unknown>;
    if (!text(p.id) || !text(p.title) || !Array.isArray(p.evidence_ids) || !p.evidence_ids.length ||
        !p.evidence_ids.every(ref => typeof ref === "string" && authorized.has(ref)) || ids.has(p.id as string)) return null;
    ids.add(p.id as string);
    const common = ["id", "title", "kind", "evidence_ids"];
    if (p.kind === "expression") { if (!keys(p, [...common, "expression"]) || !text(p.expression)) return null; }
    else if (p.kind === "plot") {
      if (!keys(p, [...common, "points"]) || !Array.isArray(p.points) || p.points.length < 2 || p.points.length > 12 ||
          !p.points.every(point => Array.isArray(point) && point.length === 2 && point.every(number))) return null;
    } else if (p.kind === "graph") {
      if (!keys(p, [...common, "nodes", "edges"]) || !Array.isArray(p.nodes) || !p.nodes.length || p.nodes.length > 12 || !p.nodes.every(text) ||
          !Array.isArray(p.edges) || p.edges.length > 24 || !p.edges.every(edge => Array.isArray(edge) && edge.length === 2 && edge.every(i => Number.isInteger(i) && i >= 0 && i < (p.nodes as unknown[]).length))) return null;
    } else if (p.kind === "array") {
      if (!keys(p, [...common, "values"]) || !Array.isArray(p.values) || !p.values.length || p.values.length > 12 || !p.values.every(cell)) return null;
    } else if (p.kind === "table" || p.kind === "matrix") {
      if (!keys(p, [...common, "rows"]) || !Array.isArray(p.rows) || !p.rows.length || p.rows.length > 8 ||
          !p.rows.every(row => Array.isArray(row) && row.length > 0 && row.length <= 8 && row.length === (p.rows as unknown[][])[0].length && row.every(cell))) return null;
    } else if (p.kind === "slider") {
      if (!keys(p, [...common, "min", "max", "step", "value"]) || ![p.min,p.max,p.step,p.value].every(number) ||
          (p.min as number) >= (p.max as number) || (p.step as number) <= 0 ||
          (p.step as number) > (p.max as number) - (p.min as number) ||
          (p.value as number) < (p.min as number) || (p.value as number) > (p.max as number) ||
          ((p.max as number) - (p.min as number)) / (p.step as number) > 100 ||
          Math.abs(((p.value as number) - (p.min as number)) / (p.step as number) -
            Math.round(((p.value as number) - (p.min as number)) / (p.step as number))) > 1e-8) return null;
    } else return null;
    primitives.push(p as ValidatedPrimitive);
  }
  return {
    strategy: v.strategy as ValidatedTeaching["strategy"],
    next_action: v.nextAction as ValidatedTeaching["next_action"],
    informal_question: v.informalQuestion,
    canvas: {
      kind: "composable", version: 2, active: canvas.active as number, primitives,
    },
  };
}

export function attachTeaching<T extends Record<string, unknown>>(
  answer: T,
  value: unknown,
  authorized: ReadonlySet<string>,
) {
  const teaching = validateTeaching(value, authorized);
  return {
    answer: { ...answer, ...(teaching ? { teaching } : {}) },
    citations: [...new Set(teaching?.canvas?.primitives.flatMap(primitive => primitive.evidence_ids) ?? [])],
  };
}
