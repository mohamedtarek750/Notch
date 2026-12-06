import assert from "node:assert/strict";
import { test } from "node:test";
import { errors, load } from "../src/schemas";
import { structuredSchema } from "../src/tutor-sections";
import {
  ACTIONS, CANVAS_SCHEMA, STRATEGIES, attachTeaching, teachingSchema, validateTeaching,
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
  });
  assert.deepEqual(attachTeaching({ text: "A cited explanation" }, teaching(), AUTHORIZED), {
    answer: {
      text: "A cited explanation",
      teaching: {
        strategy: "experiment", next_action: "investigate",
        informal_question: "What changes as x increases?", canvas,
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
        informal_question: "What changes?", canvas,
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
