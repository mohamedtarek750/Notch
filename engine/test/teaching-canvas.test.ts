import assert from "node:assert/strict";
import { test } from "node:test";
import { errors, load } from "../src/schemas";
import { structuredSchema } from "../src/tutor-sections";
import {
  ACTIONS, CANVAS_SCHEMA, MAX_REVEAL, SIMPLE_CANVAS_SCHEMA, STRATEGIES, applyCanvasInteraction, attachTeaching, lastRevealStep, relaxSchema,
  teachingSchema, validateTeaching,
} from "../src/teaching-canvas";

const AUTHORIZED = new Set(["e1"]);
const canvas = {
  kind: "composable", version: 2, active: 0,
  primitives: [
    { id: "formula", title: "Function", kind: "expression", expression: "f(x) = 2x", evidence_ids: ["e1"] },
    { id: "input", title: "Input", kind: "slider", min: 0, max: 10, step: 1, value: 3, evidence_ids: ["e1"] },
  ],
};
const teaching = (over: Record<string, unknown> = {}) => ({
  strategy: "experiment", nextAction: "investigate", informalQuestion: "What changes as x increases?",
  responseInterpretation: "not_assessed",
  canvas, ...over,
});
const baseSchema = {
  type: "object", properties: { answer: { type: "string" } }, required: ["answer"],
};

test("teaching generation schema is versioned, bounded, and adds required output without mutation", () => {
  const generated = teachingSchema(structuredSchema(baseSchema));
  assert.deepEqual(generated.required, ["answer", "sections", "teaching"]);
  assert.deepEqual(baseSchema.required, ["answer"]);
  assert.deepEqual(errors({
    answer: "Grounded explanation",
    sections: [{ kind: "step", text: "A step", evidenceIds: ["e1"] }],
    teaching: teaching(),
  }, generated), []);
  assert.deepEqual(errors({ kind: "composable", version: 2, active: 0, primitives: canvas.primitives }, CANVAS_SCHEMA), []);
  assert.equal(STRATEGIES.length, 7);
  assert.equal(ACTIONS.length, 4);
});

test("teaching output validates the strategy and only cited, bounded data primitives", () => {
  assert.deepEqual(validateTeaching(teaching(), AUTHORIZED), {
    strategy: "experiment", next_action: "investigate", informal_question: "What changes as x increases?", canvas,
    response_interpretation: "not_assessed",
  });
  assert.deepEqual(attachTeaching({ text: "A cited explanation" }, teaching(), AUTHORIZED), {
    answer: {
      text: "A cited explanation",
      teaching: {
        strategy: "experiment", next_action: "investigate",
        informal_question: "What changes as x increases?", response_interpretation: "not_assessed", canvas,
      },
    },
    citations: ["e1"],
  });
  for (const strategy of STRATEGIES)
    assert.ok(validateTeaching(teaching({ strategy }), AUTHORIZED));
  for (const invalid of [
    teaching({ strategy: "fixed_sequence" }),
    teaching({ nextAction: "grade" }),
    teaching({ informalQuestion: "?".repeat(501) }),
    teaching({ canvas: { ...canvas, version: 1 } }),
    teaching({ canvas: { ...canvas, primitives: [{ ...canvas.primitives[0], evidence_ids: ["foreign"] }] } }),
    teaching({ canvas: { ...canvas, primitives: [{ ...canvas.primitives[0], code: "run()" }] } }),
    teaching({ canvas: { ...canvas, active: 2 } }),
    teaching({ canvas: { ...canvas, primitives: [canvas.primitives[0], canvas.primitives[0]] } }),
    teaching({ canvas: { ...canvas, primitives: [{ ...canvas.primitives[1], max: 10001 }] } }),
    teaching({ canvas: { ...canvas, primitives: [{ ...canvas.primitives[1], step: 2, value: 3 }] } }),
  ]) assert.equal(validateTeaching(invalid, AUTHORIZED), null);
});

test("malformed teaching falls back to cited explanation and result contract rejects malformed canvases", () => {
  const fallback = attachTeaching(
    { text: "Plain cited explanation", locale: "en" },
    teaching({ canvas: { ...canvas, version: 3 } }),
    AUTHORIZED,
  );
  assert.deepEqual(fallback, {
    answer: { text: "Plain cited explanation", locale: "en" },
    citations: [],
  });
  const result = load("tutor_answer", "result");
  const base = {
    answer: {
      text: "Grounded explanation", locale: "en",
      teaching: {
        strategy: "experiment", next_action: "investigate",
        informal_question: "What changes?", response_interpretation: "not_assessed", canvas,
      },
    },
    citations: ["e1"], refused: null, tokens: 1,
  };
  assert.deepEqual(errors(base, result), []);
  assert.notDeepEqual(errors({
    ...base, answer: { ...base.answer, teaching: { ...base.answer.teaching, canvas: { ...canvas, version: 3 } } },
  }, result), []);
  assert.notDeepEqual(errors({
    ...base, answer: { ...base.answer, teaching: { ...base.answer.teaching, extra: true } },
  }, result), []);
  assert.deepEqual(errors({
    answer: fallback.answer, citations: ["e1"], refused: null, tokens: 1,
  }, result), []);
});

test("connected canvas recomputes expressions, plots, tables and highlights from shared variables", () => {
  const connected = {
    kind: "composable", version: 2, active: 0,
    primitives: [
      { id: "formula", title: "Rule", kind: "expression", expression: "f(x) = 2x", evidence_ids: ["e1"] },
      { id: "plot", title: "Graph", kind: "plot", points: [[0, 0], [3, 6]], evidence_ids: ["e1"] },
      { id: "table", title: "Values", kind: "table", rows: [["x", "f(x)"], [3, 6]], evidence_ids: ["e1"] },
      { id: "input", title: "Input", kind: "slider", min: 0, max: 10, step: 1, value: 3, variable_id: "x", evidence_ids: ["e1"] },
    ],
    variables: [
      { id: "x", kind: "input", value: 3 },
      { id: "y", kind: "derived", expression: [{ op: "variable", id: "x" }, { op: "constant", value: 2 }, { op: "multiply" }] },
    ],
    bindings: [
      { component_id: "formula", target: "expression", segments: [{ text: "f(" }, { variable: "x" }, { text: ") = " }, { variable: "y" }] },
      { component_id: "plot", target: "points", points: [
        { x: [{ op: "constant", value: 0 }], y: [{ op: "constant", value: 0 }] },
        { x: [{ op: "variable", id: "x" }], y: [{ op: "variable", id: "y" }] },
      ] },
      { component_id: "table", target: "rows", rows: [
        ["x", "f(x)"], [{ expression: [{ op: "variable", id: "x" }] }, { expression: [{ op: "variable", id: "y" }] }],
      ] },
      { component_id: "formula", target: "highlighted", expression: [
        { op: "variable", id: "x" }, { op: "constant", value: 4 }, { op: "greater_than" },
      ] },
    ],
  };
  const generated = validateTeaching(teaching({ canvas: connected }), AUTHORIZED);
  assert.ok(generated?.canvas);
  const [formula, plot, table] = generated.canvas.primitives;
  if (formula.kind !== "expression" || plot.kind !== "plot" || table.kind !== "table")
    throw new Error("Unexpected connected teaching primitives");
  assert.equal(formula.expression, "f(3) = 6");
  assert.equal(formula.highlighted, false);
  assert.deepEqual(plot.points, [[0, 0], [3, 6]]);
  assert.deepEqual(table.rows, [["x", "f(x)"], [3, 6]]);

  const updated = applyCanvasInteraction(generated.canvas, "input", 5);
  assert.ok(updated);
  const [updatedFormula, updatedPlot, updatedTable] = updated.primitives;
  if (updatedFormula.kind !== "expression" || updatedPlot.kind !== "plot" || updatedTable.kind !== "table")
    throw new Error("Unexpected updated teaching primitives");
  assert.equal(updatedFormula.expression, "f(5) = 10");
  assert.equal(updatedFormula.highlighted, true);
  assert.deepEqual(updatedPlot.points, [[0, 0], [5, 10]]);
  assert.deepEqual(updatedTable.rows, [["x", "f(x)"], [5, 10]]);
  assert.equal(applyCanvasInteraction(generated.canvas, "input", 5.5), null);
});

test("connected canvas rejects invalid bindings, cycles, and unsafe arithmetic", () => {
  const connected = {
    kind: "composable", version: 2, active: 0,
    primitives: [
      { id: "plot", title: "Graph", kind: "plot", points: [[0, 0], [1, 1]], evidence_ids: ["e1"] },
      { id: "input", title: "Input", kind: "slider", min: 0, max: 10, step: 1, value: 1, variable_id: "x", evidence_ids: ["e1"] },
    ],
    variables: [{ id: "x", kind: "input", value: 1 }],
    bindings: [{ component_id: "plot", target: "points", points: [
      { x: [{ op: "constant", value: 0 }], y: [{ op: "constant", value: 0 }] },
      { x: [{ op: "variable", id: "x" }], y: [{ op: "variable", id: "x" }] },
    ] }],
  };
  assert.equal(validateTeaching(teaching({ canvas: { ...connected, bindings: [{ ...connected.bindings[0], component_id: "missing" }] } }), AUTHORIZED), null);
  assert.equal(validateTeaching(teaching({ canvas: { ...connected, variables: [
    { id: "x", kind: "input", value: 1 },
    { id: "y", kind: "derived", expression: [{ op: "variable", id: "y" }] },
  ] } }), AUTHORIZED), null);
  assert.equal(validateTeaching(teaching({ canvas: { ...connected, bindings: [
    { ...connected.bindings[0], points: [
      { x: [{ op: "constant", value: 0 }], y: [{ op: "constant", value: 0 }] },
      { x: [{ op: "variable", id: "x" }], y: [{ op: "constant", value: 1 }, { op: "constant", value: 0 }, { op: "divide" }] },
    ] },
  ] } }), AUTHORIZED), null);
});

test("the generation schema drops provider-heavy bounds, which validateTeaching still enforces", () => {
  const relaxed = relaxSchema({ type: "object", properties: { minimum: { type: "string", maxLength: 3, pattern: "^a" } },
    required: ["minimum"], minItems: 1 }) as Record<string, unknown>;
  assert.deepEqual(relaxed, { type: "object", properties: { minimum: { type: "string" } }, required: ["minimum"] });
  const text = JSON.stringify(teachingSchema(structuredSchema(baseSchema)));
  for (const keyword of ["maxLength", "minLength", "maxItems", "minItems", "pattern", "\"minimum\"", "\"maximum\""]) {
    assert.ok(!text.includes(keyword), keyword);
  }
  assert.equal(validateTeaching(teaching({ informalQuestion: "?".repeat(501) }), AUTHORIZED), null);
});

test("the simple teaching schema accepts separate primitives and the same output still validates", () => {
  const simple = teachingSchema(structuredSchema(baseSchema), "simple");
  assert.deepEqual(simple.required, ["answer", "sections", "teaching"]);
  assert.deepEqual(errors(canvas, SIMPLE_CANVAS_SCHEMA), []);
  assert.deepEqual(errors({
    answer: "Grounded explanation",
    sections: [{ kind: "step", text: "A step", evidenceIds: ["e1"] }],
    teaching: teaching(),
  }, simple), []);
  assert.ok(errors({ ...canvas, version: 1 }, SIMPLE_CANVAS_SCHEMA).length > 0);
  assert.ok(JSON.stringify(simple).length < JSON.stringify(teachingSchema(structuredSchema(baseSchema))).length);
});

test("Phase 4: whiteboard, code, reveal order and notes are bounded, cited, display-only data", () => {
  const board = {
    kind: "composable", version: 2, active: 0,
    primitives: [
      { id: "rule", title: "Rule", kind: "expression", expression: "y = 2x", evidence_ids: ["e1"], reveal: 0, note: "Start from the rule." },
      { id: "loop", title: "Code", kind: "code", lines: ["for x in range(3):", "    print(2 * x)"], evidence_ids: ["e1"], reveal: 1 },
      { id: "flow", title: "Whiteboard", kind: "diagram", evidence_ids: ["e1"], reveal: 2,
        shapes: [{ shape: "box", label: "Input", x: 0, y: 1 }, { shape: "circle", label: "Double", x: 2, y: 1 }, { shape: "note", label: "Output", x: 4, y: 1 }],
        arrows: [[0, 1], [1, 2]] },
    ],
  };
  const accepted = validateTeaching(teaching({ canvas: board }), AUTHORIZED);
  assert.deepEqual(accepted?.canvas, board);
  assert.equal(lastRevealStep(board), 2);
  assert.equal(MAX_REVEAL, 5);
  assert.deepEqual(errors(board, CANVAS_SCHEMA), []);
  assert.deepEqual(errors(board, SIMPLE_CANVAS_SCHEMA), []);
  const change = (index: number, patch: Record<string, unknown>) => ({
    ...board, primitives: board.primitives.map((part, i) => i === index ? { ...part, ...patch } : part),
  });
  for (const bad of [
    change(0, { reveal: 6 }), change(0, { reveal: 1.5 }), change(0, { note: "" }), change(0, { note: "x".repeat(161) }),
    change(1, { lines: [] }), change(1, { lines: ["  "] }), change(1, { lines: Array(13).fill("x") }), change(1, { run: true }),
    change(2, { shapes: [{ shape: "star", label: "A", x: 0, y: 0 }] }),
    change(2, { shapes: [{ shape: "box", label: "A", x: 6, y: 0 }] }),
    change(2, { shapes: [{ shape: "box", label: "A", x: 0, y: 0 }, { shape: "box", label: "B", x: 0, y: 0 }], arrows: [] }),
    change(2, { arrows: [[0, 3]] }), change(2, { arrows: [[1, 1]] }),
    change(2, { shapes: [{ shape: "box", label: "A", x: 0, y: 0, html: "<b>" }], arrows: [] }),
  ]) assert.equal(validateTeaching(teaching({ canvas: bad }), AUTHORIZED), null, JSON.stringify(bad.primitives));
  // Uncited whiteboard content is refused like any other component.
  assert.equal(validateTeaching(teaching({ canvas: change(2, { evidence_ids: ["foreign"] }) }), AUTHORIZED), null);
});
