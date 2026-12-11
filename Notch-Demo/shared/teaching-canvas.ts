/** Shared pure teaching-canvas contract and evaluator; imported by the engine and browser UI. */
/** Data-only, cited teaching output. The model chooses; developer code validates and renders. */
export const STRATEGIES = ["direct", "step_by_step", "worked_example", "inquiry", "predict_explain", "experiment", "socratic"] as const;
export const ACTIONS = ["explain", "ask", "investigate", "reflect"] as const;
export const RESPONSE_INTERPRETATIONS = ["not_assessed", "understood", "partially_understood", "possible_misconception", "unclear"] as const;
export type CanvasExpressionInstruction =
  | { op: "constant"; value: number }
  | { op: "variable"; id: string }
  | { op: "add" | "subtract" | "multiply" | "divide" | "min" | "max" |
      "less_than" | "less_than_or_equal" | "greater_than" | "greater_than_or_equal" | "equal" }
  | { op: "absolute" | "negate" };
export type CanvasExpression = CanvasExpressionInstruction[];
export type CanvasVariable =
  | { id: string; kind: "input" | "constant"; value: number }
  | { id: string; kind: "derived"; expression: CanvasExpression };
export type CanvasCell = string | number | { expression: CanvasExpression };
export type TeachingBinding =
  | { component_id: string; target: "expression"; segments: ({ text: string } | { variable: string } | { expression: CanvasExpression })[] }
  | { component_id: string; target: "points"; points: { x: CanvasExpression; y: CanvasExpression }[] }
  | { component_id: string; target: "rows"; rows: CanvasCell[][] }
  | { component_id: string; target: "values"; values: CanvasCell[] }
  | { component_id: string; target: "highlighted"; expression: CanvasExpression };
export type DiagramShape = { shape: "box" | "circle" | "note"; label: string; x: number; y: number };
/** `reveal` orders progressive reveal (0 shows first); `note` is a short cited annotation drawn beside the component. */
export type TeachingPrimitive = { id: string; title: string; evidence_ids: string[]; highlighted?: boolean; reveal?: number; note?: string } & (
  | { kind: "expression"; expression: string }
  | { kind: "plot"; points: [number, number][] }
  | { kind: "graph"; nodes: string[]; edges: [number, number][] }
  | { kind: "array"; values: (string | number)[] }
  | { kind: "table" | "matrix"; rows: (string | number)[][] }
  | { kind: "slider"; min: number; max: number; step: number; value: number; variable_id?: string }
  | { kind: "code"; lines: string[] }
  | { kind: "diagram"; shapes: DiagramShape[]; arrows: [number, number][] }
);
export type ComposableTeachingCanvas = {
  kind: "composable"; version: 2; active: number; primitives: TeachingPrimitive[];
  variables?: CanvasVariable[]; bindings?: TeachingBinding[];
};
const KINDS = ["expression", "plot", "graph", "array", "table", "matrix", "slider", "code", "diagram"];
const MAX_PRIMITIVES = 6;
/** Reveal steps run 0..MAX_REVEAL; a canvas without `reveal` fields shows everything at once. */
export const MAX_REVEAL = 5;
const MAX_CODE_LINES = 12;
const MAX_SHAPES = 8;
const MAX_ARROWS = 12;
const DIAGRAM_COLUMNS = 6;
const DIAGRAM_ROWS = 4;
const SHAPES = ["box", "circle", "note"];
const MAX_VARIABLES = 12;
const MAX_BINDINGS = 12;
const MAX_EXPRESSION_INSTRUCTIONS = 32;
const MAX_EXPRESSION_STACK = 16;
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 160;
const identifier = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(v);
const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10000;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).length === allowed.length && allowed.every(key => Object.hasOwn(v, key));
const cell = (v: unknown) => number(v) || text(v);
const common = {
  id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" },
  title: { type: "string", minLength: 1, maxLength: 160 },
  kind: { type: "string", enum: [...KINDS] },
  evidence_ids: { type: "array", minItems: 1, items: { type: "string", minLength: 1, maxLength: 200 } },
  highlighted: { type: "boolean" },
  reveal: { type: "integer", minimum: 0, maximum: MAX_REVEAL },
  note: { type: "string", minLength: 1, maxLength: 160 },
};
const boundedNumber = { type: "number", minimum: -10000, maximum: 10000 };
const strictObject = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: "object", additionalProperties: false, properties, required,
});
const cellSchema = { anyOf: [
  { type: "string", minLength: 1, maxLength: 160 },
  boundedNumber,
  strictObject({ expression: { type: "array", minItems: 1, maxItems: MAX_EXPRESSION_INSTRUCTIONS, items: { anyOf: [
    strictObject({ op: { const: "constant" }, value: boundedNumber }),
    strictObject({ op: { const: "variable" }, id: { type: "string", minLength: 1, maxLength: 48 } }),
    strictObject({ op: { enum: ["add", "subtract", "multiply", "divide", "min", "max", "less_than", "less_than_or_equal", "greater_than", "greater_than_or_equal", "equal"] } }),
    strictObject({ op: { enum: ["absolute", "negate"] } }),
  ] } } }),
] };
const expression = { type: "array", minItems: 1, maxItems: MAX_EXPRESSION_INSTRUCTIONS, items: { anyOf: [
  strictObject({ op: { const: "constant" }, value: boundedNumber }),
  strictObject({ op: { const: "variable" }, id: { type: "string", minLength: 1, maxLength: 48 } }),
  ...(["add", "subtract", "multiply", "divide", "min", "max", "less_than", "less_than_or_equal",
    "greater_than", "greater_than_or_equal", "equal"] as const).map(op => strictObject({ op: { const: op } })),
  ...(["absolute", "negate"] as const).map(op => strictObject({ op: { const: op } })),
] } };
const primitive = (kind: string, properties: Record<string, unknown>, fields: string[]) => strictObject({
  ...common, ...properties, kind: { const: kind },
}, ["id", "title", "kind", "evidence_ids", ...fields]);
const variableSchema = { anyOf: [
  strictObject({ id: { type: "string", minLength: 1, maxLength: 48 }, kind: { const: "input" }, value: boundedNumber }),
  strictObject({ id: { type: "string", minLength: 1, maxLength: 48 }, kind: { const: "constant" }, value: boundedNumber }),
  strictObject({ id: { type: "string", minLength: 1, maxLength: 48 }, kind: { const: "derived" }, expression }),
] };
const bindingCellSchema = { anyOf: [
  { type: "string", minLength: 1, maxLength: 160 }, boundedNumber,
  strictObject({ expression }),
] };
const segmentSchema = { anyOf: [
  strictObject({ text: { type: "string", minLength: 1, maxLength: 80 } }),
  strictObject({ variable: { type: "string", minLength: 1, maxLength: 48 } }),
  strictObject({ expression }),
] };
const bindingSchema = { anyOf: [
  strictObject({
    component_id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, target: { const: "expression" },
    segments: { type: "array", minItems: 1, maxItems: 16, items: segmentSchema },
  }),
  strictObject({
    component_id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, target: { const: "points" },
    points: { type: "array", minItems: 2, maxItems: 12, items: strictObject({ x: expression, y: expression }) },
  }),
  strictObject({
    component_id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, target: { const: "rows" },
    rows: { type: "array", minItems: 1, maxItems: 8, items: {
      type: "array", minItems: 1, maxItems: 8, items: bindingCellSchema,
    } },
  }),
  strictObject({
    component_id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, target: { const: "values" },
    values: { type: "array", minItems: 1, maxItems: 12, items: bindingCellSchema },
  }),
  strictObject({
    component_id: { type: "string", minLength: 1, maxLength: 48, pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, target: { const: "highlighted" },
    expression,
  }),
] };
const primitiveFields = (kind: string) => {
  switch (kind) {
    case "expression": return ["expression"];
    case "plot": return ["points"];
    case "graph": return ["nodes", "edges"];
    case "array": return ["values"];
    case "table":
    case "matrix": return ["rows"];
    case "slider": return ["min", "max", "step", "value"];
    case "code": return ["lines"];
    case "diagram": return ["shapes", "arrows"];
    default: return [];
  }
};

type Value = number | boolean;
type Variable = CanvasVariable;
type Canvas = { kind: "composable"; version: 2; active: number; primitives: Record<string, unknown>[]; variables?: Variable[]; bindings?: Record<string, unknown>[] };
type TeachingOutput = {
  strategy: (typeof STRATEGIES)[number];
  next_action: (typeof ACTIONS)[number];
  informal_question: string;
  response_interpretation: (typeof RESPONSE_INTERPRETATIONS)[number];
  canvas: Canvas | null;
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
      variable_id: { type: "string", minLength: 1, maxLength: 48 },
    }, ["min", "max", "step", "value"]),
    primitive("code", { lines: { type: "array", minItems: 1, maxItems: MAX_CODE_LINES, items: { type: "string", maxLength: 160 } } }, ["lines"]),
    primitive("diagram", {
      shapes: { type: "array", minItems: 1, maxItems: MAX_SHAPES, items: strictObject({
        shape: { type: "string", enum: SHAPES }, label: { type: "string", minLength: 1, maxLength: 60 },
        x: { type: "integer", minimum: 0, maximum: DIAGRAM_COLUMNS - 1 }, y: { type: "integer", minimum: 0, maximum: DIAGRAM_ROWS - 1 },
      }) },
      arrows: { type: "array", maxItems: MAX_ARROWS, items: { type: "array", minItems: 2, maxItems: 2, items: { type: "integer", minimum: 0, maximum: MAX_SHAPES - 1 } } },
    }, ["shapes", "arrows"]),
  ],
};
export const CANVAS_SCHEMA = strictObject({
  kind: { const: "composable" }, version: { const: 2 }, active: { type: "integer", minimum: 0, maximum: MAX_PRIMITIVES - 1 },
  primitives: { type: "array", minItems: 1, maxItems: MAX_PRIMITIVES, items: PRIMITIVE_SCHEMA },
  variables: { type: "array", minItems: 1, maxItems: MAX_VARIABLES, items: variableSchema },
  bindings: { type: "array", minItems: 1, maxItems: MAX_BINDINGS, items: bindingSchema },
}, ["kind", "version", "active", "primitives"]);

function evaluateExpression(raw: unknown, resolve: (id: string) => Value | null): Value | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_EXPRESSION_INSTRUCTIONS) return null;
  const stack: Value[] = [];
  for (const instruction of raw) {
    if (!record(instruction) || typeof instruction.op !== "string") return null;
    if (instruction.op === "constant") {
      if (!keys(instruction, ["op", "value"]) || !number(instruction.value)) return null;
      stack.push(instruction.value);
    } else if (instruction.op === "variable") {
      if (!keys(instruction, ["op", "id"]) || !identifier(instruction.id)) return null;
      const value = resolve(instruction.id);
      if (value === null) return null;
      stack.push(value);
    } else if (instruction.op === "absolute" || instruction.op === "negate") {
      if (!keys(instruction, ["op"]) || stack.length < 1) return null;
      const value = stack.pop();
      if (typeof value !== "number") return null;
      stack.push(instruction.op === "absolute" ? Math.abs(value) : -value);
    } else {
      const operations = new Set(["add", "subtract", "multiply", "divide", "min", "max",
        "less_than", "less_than_or_equal", "greater_than", "greater_than_or_equal", "equal"]);
      if (!keys(instruction, ["op"]) || !operations.has(instruction.op) || stack.length < 2) return null;
      const right = stack.pop();
      const left = stack.pop();
      if (typeof left !== "number" || typeof right !== "number") return null;
      switch (instruction.op) {
        case "add": stack.push(left + right); break;
        case "subtract": stack.push(left - right); break;
        case "multiply": stack.push(left * right); break;
        case "divide": if (right === 0) return null; stack.push(left / right); break;
        case "min": stack.push(Math.min(left, right)); break;
        case "max": stack.push(Math.max(left, right)); break;
        case "less_than": stack.push(left < right); break;
        case "less_than_or_equal": stack.push(left <= right); break;
        case "greater_than": stack.push(left > right); break;
        case "greater_than_or_equal": stack.push(left >= right); break;
        case "equal": stack.push(left === right); break;
      }
    }
    if (stack.length > MAX_EXPRESSION_STACK || stack.some(value => typeof value === "number" && !number(value))) return null;
  }
  return stack.length === 1 ? stack[0] : null;
}

function resolveVariables(variables: Variable[], primitives: Record<string, unknown>[]) {
  const byId = new Map(variables.map(variable => [variable.id, variable]));
  if (byId.size !== variables.length || variables.some(variable => !identifier(variable.id))) return null;
  const sliders = primitives.filter(primitive => primitive.kind === "slider");
  const inputIds = new Set<string>();
  for (const slider of sliders) {
    if (!identifier(slider.variable_id)) return null;
    const variable = byId.get(slider.variable_id);
    if (!variable || variable.kind !== "input" || inputIds.has(slider.variable_id) ||
        !number(slider.min) || !number(slider.max) || !number(slider.step) || !number(slider.value) ||
        slider.min >= slider.max || slider.step <= 0 || slider.step > slider.max - slider.min ||
        slider.value < slider.min || slider.value > slider.max ||
        (slider.max - slider.min) / slider.step > 100 ||
        Math.abs((slider.value - slider.min) / slider.step - Math.round((slider.value - slider.min) / slider.step)) > 1e-8 ||
        variable.value !== slider.value) return null;
    inputIds.add(slider.variable_id);
  }
  if (variables.some(variable => variable.kind === "input" && !inputIds.has(variable.id))) return null;

  const values = new Map<string, Value>();
  const resolving = new Set<string>();
  const resolve = (id: string): Value | null => {
    if (values.has(id)) return values.get(id)!;
    const variable = byId.get(id);
    if (!variable || resolving.has(id)) return null;
    resolving.add(id);
    const value: Value | null = variable.kind === "derived"
      ? evaluateExpression(variable.expression, resolve)
      : number(variable.value) ? variable.value : null;
    resolving.delete(id);
    if (value === null || (typeof value === "number" && !number(value))) return null;
    values.set(id, value);
    return value;
  };
  for (const variable of variables) if (resolve(variable.id) === null || typeof resolve(variable.id) !== "number") return null;
  return values;
}

function renderValue(value: unknown): string | number | null {
  if (typeof value === "string") return text(value) ? value : null;
  return number(value) ? value : null;
}

function evaluateBindings(canvas: Canvas, values: Map<string, Value>) {
  const primitives = canvas.primitives.map(primitive => ({ ...primitive }));
  const byId = new Map(primitives.map(primitive => [primitive.id as string, primitive]));
  const seen = new Set<string>();
  for (const binding of canvas.bindings ?? []) {
    if (!record(binding) || !identifier(binding.component_id) || typeof binding.target !== "string") return null;
    const primitive = byId.get(binding.component_id);
    const key = `${binding.component_id}:${binding.target}`;
    if (!primitive || seen.has(key)) return null;
    seen.add(key);
    const calculate = (expressionValue: unknown, expected: "number" | "boolean" = "number") => {
      const result = evaluateExpression(expressionValue, id => values.get(id) ?? null);
      return result !== null && typeof result === expected ? result : null;
    };
    if (binding.target === "expression") {
      if (primitive.kind !== "expression" || !keys(binding, ["component_id", "target", "segments"]) ||
          !Array.isArray(binding.segments) || binding.segments.length < 1 || binding.segments.length > 16) return null;
      let output = "";
      for (const segment of binding.segments) {
        if (!record(segment)) return null;
        if (keys(segment, ["text"]) && text(segment.text) && segment.text.length <= 80) output += segment.text;
        else if (keys(segment, ["variable"]) && identifier(segment.variable)) {
          const value = values.get(segment.variable);
          if (typeof value !== "number") return null;
          output += String(Number(value.toPrecision(6)));
        } else if (keys(segment, ["expression"])) {
          const value = calculate(segment.expression);
          if (typeof value !== "number") return null;
          output += String(Number(value.toPrecision(6)));
        } else return null;
        if (output.length > 160) return null;
      }
      if (!text(output)) return null;
      primitive.expression = output;
    } else if (binding.target === "points") {
      if (primitive.kind !== "plot" || !keys(binding, ["component_id", "target", "points"]) ||
          !Array.isArray(binding.points) || binding.points.length < 2 || binding.points.length > 12) return null;
      const points: [number, number][] = [];
      for (const point of binding.points) {
        if (!record(point) || !keys(point, ["x", "y"])) return null;
        const x = calculate(point.x), y = calculate(point.y);
        if (typeof x !== "number" || typeof y !== "number") return null;
        points.push([x, y]);
      }
      primitive.points = points;
    } else if (binding.target === "rows") {
      if ((primitive.kind !== "table" && primitive.kind !== "matrix") ||
          !keys(binding, ["component_id", "target", "rows"]) || !Array.isArray(binding.rows) ||
          binding.rows.length < 1 || binding.rows.length > 8) return null;
      const rows: (string | number)[][] = [];
      for (const row of binding.rows) {
        if (!Array.isArray(row) || row.length < 1 || row.length > 8 ||
            (rows.length && row.length !== rows[0].length)) return null;
        const cells: (string | number)[] = [];
        for (const item of row) {
          let value: unknown = item;
          if (record(item)) {
            if (!keys(item, ["expression"])) return null;
            value = calculate(item.expression);
          }
          const rendered = renderValue(value);
          if (rendered === null) return null;
          cells.push(rendered);
        }
        rows.push(cells);
      }
      primitive.rows = rows;
    } else if (binding.target === "values") {
      if (primitive.kind !== "array" || !keys(binding, ["component_id", "target", "values"]) ||
          !Array.isArray(binding.values) || binding.values.length < 1 || binding.values.length > 12) return null;
      const output: (string | number)[] = [];
      for (const item of binding.values) {
        let value: unknown = item;
        if (record(item)) {
          if (!keys(item, ["expression"])) return null;
          value = calculate(item.expression);
        }
        const rendered = renderValue(value);
        if (rendered === null) return null;
        output.push(rendered);
      }
      primitive.values = output;
    } else if (binding.target === "highlighted") {
      if (!keys(binding, ["component_id", "target", "expression"])) return null;
      const highlighted = calculate(binding.expression, "boolean");
      if (typeof highlighted !== "boolean") return null;
      primitive.highlighted = highlighted;
    } else return null;
  }
  return { ...canvas, primitives };
}

function validateCanvas(raw: unknown): Canvas | null {
  if (!record(raw) || !keys(raw, ["kind", "version", "active", "primitives", ...(Object.hasOwn(raw, "variables") ? ["variables"] : []),
    ...(Object.hasOwn(raw, "bindings") ? ["bindings"] : [])]) ||
      raw.kind !== "composable" || raw.version !== 2 || !Number.isInteger(raw.active) ||
      !Array.isArray(raw.primitives) || raw.primitives.length < 1 || raw.primitives.length > MAX_PRIMITIVES ||
      (raw.active as number) < 0 || (raw.active as number) >= raw.primitives.length) return null;
  const ids = new Set<string>();
  const primitives = raw.primitives as Record<string, unknown>[];
  for (const primitive of primitives) {
    if (!record(primitive) || !identifier(primitive.id) || !text(primitive.title) || !KINDS.includes(primitive.kind as string) ||
        ids.has(primitive.id) || (Object.hasOwn(primitive, "highlighted") && typeof primitive.highlighted !== "boolean")) return null;
    if (Object.hasOwn(primitive, "reveal") && (!Number.isInteger(primitive.reveal) ||
        (primitive.reveal as number) < 0 || (primitive.reveal as number) > MAX_REVEAL)) return null;
    if (Object.hasOwn(primitive, "note") && !text(primitive.note)) return null;
    ids.add(primitive.id);
    const fields = primitiveFields(primitive.kind as string);
    const allowed = ["id", "title", "kind", "evidence_ids", ...fields,
      ...(Object.hasOwn(primitive, "highlighted") ? ["highlighted"] : []),
      ...(Object.hasOwn(primitive, "reveal") ? ["reveal"] : []),
      ...(Object.hasOwn(primitive, "note") ? ["note"] : []),
      ...(primitive.kind === "slider" && Object.hasOwn(primitive, "variable_id") ? ["variable_id"] : [])];
    if (!keys(primitive, allowed)) return null;
    if (primitive.kind === "expression" && !text(primitive.expression)) return null;
    if (primitive.kind === "plot" && (!Array.isArray(primitive.points) || primitive.points.length < 2 ||
        primitive.points.length > 12 || !primitive.points.every(point =>
          Array.isArray(point) && point.length === 2 && point.every(number)))) return null;
    if (primitive.kind === "graph" && (!Array.isArray(primitive.nodes) || primitive.nodes.length < 1 ||
        primitive.nodes.length > 12 || !primitive.nodes.every(text) || !Array.isArray(primitive.edges) ||
        primitive.edges.length > 24 || !primitive.edges.every(edge =>
          Array.isArray(edge) && edge.length === 2 && edge.every(i =>
            Number.isInteger(i) && (i as number) >= 0 && (i as number) < (primitive.nodes as unknown[]).length)))) return null;
    if (primitive.kind === "array" && (!Array.isArray(primitive.values) || primitive.values.length < 1 ||
        primitive.values.length > 12 || !primitive.values.every(cell))) return null;
    if ((primitive.kind === "table" || primitive.kind === "matrix") &&
        (!Array.isArray(primitive.rows) || primitive.rows.length < 1 || primitive.rows.length > 8 ||
          !primitive.rows.every(row => Array.isArray(row) && row.length > 0 && row.length <= 8 &&
            row.length === (primitive.rows as unknown[][])[0].length && row.every(cell)))) return null;
    if (primitive.kind === "code" && (!Array.isArray(primitive.lines) || primitive.lines.length < 1 ||
        primitive.lines.length > MAX_CODE_LINES || !primitive.lines.every(line => typeof line === "string" && line.length <= 160) ||
        !primitive.lines.some(line => (line as string).trim()))) return null;
    if (primitive.kind === "diagram" && !validDiagram(primitive.shapes, primitive.arrows)) return null;
    if (primitive.kind === "slider") {
      const { min, max, step, value } = primitive;
      if (!number(min) || !number(max) || !number(step) || !number(value) ||
          min >= max || step <= 0 || step > max - min ||
          value < min || value > max ||
          (max - min) / step > 100 ||
          Math.abs((value - min) / step - Math.round((value - min) / step)) > 1e-8 ||
          (Object.hasOwn(primitive, "variable_id") && !identifier(primitive.variable_id))) return null;
    }
    if (!Array.isArray(primitive.evidence_ids) || !primitive.evidence_ids.length ||
        !primitive.evidence_ids.every(id => typeof id === "string" && id.length > 0 && id.length <= 200)) return null;
  }
  const hasVariables = Object.hasOwn(raw, "variables");
  const hasBindings = Object.hasOwn(raw, "bindings");
  if (hasVariables !== hasBindings) return null;
  if (!hasVariables) {
    if (primitives.some(primitive => Object.hasOwn(primitive, "variable_id"))) return null;
    return raw as Canvas;
  }
  if (!Array.isArray(raw.variables) || raw.variables.length < 1 || raw.variables.length > MAX_VARIABLES ||
      !Array.isArray(raw.bindings) || raw.bindings.length < 1 || raw.bindings.length > MAX_BINDINGS) return null;
  const variables: Variable[] = [];
  for (const rawVariable of raw.variables) {
    if (!record(rawVariable) || !identifier(rawVariable.id)) return null;
    if (rawVariable.kind === "input" || rawVariable.kind === "constant") {
      if (!keys(rawVariable, ["id", "kind", "value"]) || !number(rawVariable.value)) return null;
    } else if (rawVariable.kind === "derived") {
      if (!keys(rawVariable, ["id", "kind", "expression"]) || !Array.isArray(rawVariable.expression) ||
          rawVariable.expression.length < 1 || rawVariable.expression.length > MAX_EXPRESSION_INSTRUCTIONS) return null;
    } else return null;
    variables.push(rawVariable as Variable);
  }
  const bindings = raw.bindings as Record<string, unknown>[];
  const values = resolveVariables(variables, primitives);
  if (!values || !validateBindings(bindings, primitives, values)) return null;
  const canvas = raw as Canvas;
  return evaluateBindings(canvas, values);
}

function validDiagram(shapes: unknown, arrows: unknown) {
  if (!Array.isArray(shapes) || shapes.length < 1 || shapes.length > MAX_SHAPES ||
      !Array.isArray(arrows) || arrows.length > MAX_ARROWS) return false;
  const cells = new Set<string>();
  for (const shape of shapes) {
    if (!record(shape) || !keys(shape, ["shape", "label", "x", "y"]) || !SHAPES.includes(shape.shape as string) ||
        !text(shape.label) || shape.label.length > 60 ||
        !Number.isInteger(shape.x) || (shape.x as number) < 0 || (shape.x as number) >= DIAGRAM_COLUMNS ||
        !Number.isInteger(shape.y) || (shape.y as number) < 0 || (shape.y as number) >= DIAGRAM_ROWS) return false;
    const cellKey = `${shape.x}:${shape.y}`;
    if (cells.has(cellKey)) return false;
    cells.add(cellKey);
  }
  return arrows.every(arrow => Array.isArray(arrow) && arrow.length === 2 && arrow[0] !== arrow[1] &&
    arrow.every(index => Number.isInteger(index) && index >= 0 && index < shapes.length));
}

/** The highest reveal step used by a canvas (0 when every component shows at once). */
export function lastRevealStep(canvas: { primitives: { reveal?: unknown }[] }) {
  return Math.max(0, ...canvas.primitives.map(part => typeof part.reveal === "number" ? part.reveal : 0));
}

function validateBindings(bindings: Record<string, unknown>[], primitives: Record<string, unknown>[], values: Map<string, Value>) {
  if (bindings.length > MAX_BINDINGS) return false;
  const ids = new Set(primitives.map(primitive => primitive.id as string));
  const seen = new Set<string>();
  for (const binding of bindings) {
    if (!record(binding) || typeof binding.component_id !== "string" || !ids.has(binding.component_id) ||
        typeof binding.target !== "string") return false;
    const targetKey = `${binding.component_id}:${binding.target}`;
    if (seen.has(targetKey)) return false;
    seen.add(targetKey);
  }
  return evaluateBindings({ kind: "composable", version: 2, active: 0, primitives, bindings }, values) !== null;
}

export function validateTeaching(value: unknown, authorized: ReadonlySet<string>): TeachingOutput | null {
  if (!record(value) || !keys(value, ["strategy", "nextAction", "informalQuestion", "responseInterpretation", "canvas"]) ||
      !STRATEGIES.includes(value.strategy as typeof STRATEGIES[number]) ||
      !ACTIONS.includes(value.nextAction as typeof ACTIONS[number]) ||
      !RESPONSE_INTERPRETATIONS.includes(value.responseInterpretation as typeof RESPONSE_INTERPRETATIONS[number]) ||
      typeof value.informalQuestion !== "string" || value.informalQuestion.length > 500) return null;
  if (value.canvas === null) return {
    strategy: value.strategy as TeachingOutput["strategy"], next_action: value.nextAction as TeachingOutput["next_action"],
    informal_question: value.informalQuestion, response_interpretation: value.responseInterpretation as TeachingOutput["response_interpretation"],
    canvas: null,
  };
  const canvas = validateCanvas(value.canvas);
  if (!canvas || canvas.primitives.some(primitive =>
    !Array.isArray(primitive.evidence_ids) || !primitive.evidence_ids.length ||
    !primitive.evidence_ids.every(ref => typeof ref === "string" && authorized.has(ref)))) return null;
  return {
    strategy: value.strategy as TeachingOutput["strategy"], next_action: value.nextAction as TeachingOutput["next_action"],
    informal_question: value.informalQuestion, response_interpretation: value.responseInterpretation as TeachingOutput["response_interpretation"],
    canvas,
  };
}

export function applyCanvasInteraction(raw: unknown, componentId: string, value: number): ComposableTeachingCanvas | null {
  const canvas = validateCanvas(raw);
  if (!canvas || !text(componentId) || !number(value)) return null;
  const slider = canvas.primitives.find(primitive => primitive.id === componentId && primitive.kind === "slider");
  if (!slider || value < (slider.min as number) || value > (slider.max as number)) return null;
  const steps = (value - (slider.min as number)) / (slider.step as number);
  if (Math.abs(steps - Math.round(steps)) > 1e-8) return null;
  const primitives = canvas.primitives.map(primitive =>
    primitive.id === componentId ? { ...primitive, value } : primitive);
  if (!canvas.variables) return { ...canvas, primitives } as ComposableTeachingCanvas;
  const variableId = slider.variable_id as string;
  const variables = canvas.variables.map(variable =>
    variable.id === variableId && variable.kind === "input" ? { ...variable, value } : variable);
  const updated = { ...canvas, primitives, variables };
  const values = resolveVariables(variables, primitives);
  return values ? evaluateBindings(updated, values) as ComposableTeachingCanvas : null;
}

// Keywords the model provider counts as serving states. The model is shown the shape only; every bound
// is still enforced on its output by validateTeaching/validateCanvas, so relaxing them loosens nothing.
const RELAXED_KEYWORDS = new Set(["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "pattern"]);

/** A copy of `schema` without length, count, range and pattern keywords (property names are kept). */
export function relaxSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(relaxSchema);
  if (!record(schema)) return schema;
  return Object.fromEntries(Object.entries(schema)
    .filter(([key]) => !RELAXED_KEYWORDS.has(key))
    .map(([key, value]) => [key, key === "properties" && record(value)
      ? Object.fromEntries(Object.entries(value).map(([name, child]) => [name, relaxSchema(child)]))
      : relaxSchema(value)]));
}

const plainCell = { anyOf: [{ type: "string" }, { type: "number" }] };
const plainRows = { type: "array", items: { type: "array", items: plainCell } };
/** Separate primitives without shared variables or bindings: the fallback when the connected canvas is refused. */
export const SIMPLE_CANVAS_SCHEMA = strictObject({
  kind: { const: "composable" }, version: { const: 2 }, active: { type: "integer" },
  primitives: { type: "array", items: { anyOf: [
    primitive("expression", { expression: { type: "string" } }, ["expression"]),
    primitive("plot", { points: { type: "array", items: { type: "array", items: { type: "number" } } } }, ["points"]),
    primitive("graph", {
      nodes: { type: "array", items: { type: "string" } },
      edges: { type: "array", items: { type: "array", items: { type: "integer" } } },
    }, ["nodes", "edges"]),
    primitive("array", { values: { type: "array", items: plainCell } }, ["values"]),
    primitive("table", { rows: plainRows }, ["rows"]),
    primitive("matrix", { rows: plainRows }, ["rows"]),
    primitive("slider", { min: { type: "number" }, max: { type: "number" }, step: { type: "number" }, value: { type: "number" } },
      ["min", "max", "step", "value"]),
    primitive("code", { lines: { type: "array", items: { type: "string" } } }, ["lines"]),
    primitive("diagram", {
      shapes: { type: "array", items: strictObject({ shape: { type: "string", enum: SHAPES }, label: { type: "string" }, x: { type: "integer" }, y: { type: "integer" } }) },
      arrows: { type: "array", items: { type: "array", items: { type: "integer" } } },
    }, ["shapes", "arrows"]),
  ] } },
}, ["kind", "version", "active", "primitives"]);

/** Teaching output schema for the model. `connected` allows shared variables and bindings; `simple` does not. */
export function teachingSchema<T extends { properties: Record<string, unknown>; required: string[] }>(
  base: T, level: "connected" | "simple" = "connected",
): T {
  return relaxSchema({ ...base, properties: { ...base.properties, teaching: strictObject({
    strategy: { type: "string", enum: [...STRATEGIES] }, nextAction: { type: "string", enum: [...ACTIONS] },
    informalQuestion: { type: "string", maxLength: 500 },
    responseInterpretation: { type: "string", enum: [...RESPONSE_INTERPRETATIONS] },
    canvas: { anyOf: [{ type: "null" }, level === "connected" ? CANVAS_SCHEMA : SIMPLE_CANVAS_SCHEMA] },
  }) }, required: [...base.required, "teaching"] }) as T;
}

export function attachTeaching<T extends Record<string, unknown>>(
  answer: T,
  value: unknown,
  authorized: ReadonlySet<string>,
) {
  const teaching = validateTeaching(value, authorized);
  return {
    answer: { ...answer, ...(teaching ? { teaching } : {}) },
    citations: [...new Set(teaching?.canvas?.primitives.flatMap(primitive =>
      Array.isArray(primitive.evidence_ids) ? primitive.evidence_ids.filter((id): id is string => typeof id === "string") : []) ?? [])],
  };
}
