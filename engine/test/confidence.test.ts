import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfidenceScores, scoreConcepts, shouldRetryConfidence } from "../src/confidence";
import { SourceError } from "../src/reference";

const concept = (id: string, evidenceIds = ["p1"]) => ({ id, label: { en: id, ar: "مفهوم" }, evidenceIds });
const source = { id: "p1", page: 4, section: null, text: "The source page explains these concepts." };

test("controlled Gemini confidence scoring does not automatically retry", () => {
  const provider = process.env.LLM_PROVIDER;
  const guard = process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
  try {
    process.env.LLM_PROVIDER = "gemini";
    process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = "1";
    assert.equal(shouldRetryConfidence(true, 1), false);
    delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    assert.equal(shouldRetryConfidence(true, 1), true);
  } finally {
    if (provider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = provider;
    if (guard === undefined) delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    else process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = guard;
  }
});

test("accepts one integer score per concept, including the boundaries", () => {
  const scores = [{ id: "a", score: 0 }, { id: "b", score: 100 }];
  assert.deepEqual(readConfidenceScores({ scores }, ["a", "b"]), { a: { score: 0 }, b: { score: 100 } });
  for (const bad of [
    [],
    [{ id: "a", score: 0 }],
    [...scores, { id: "a", score: 1 }],
    [{ id: "a", score: 1.5 }, scores[1]],
    [{ id: "a", score: 101 }, scores[1]],
    [{ id: "extra", score: 80 }, scores[1]],
  ]) {
    assert.equal(readConfidenceScores({ scores: bad }, ["a", "b"]), null);
  }
});

test("reserves the budget, shares the cited source page, and charges actual tokens", async () => {
  const stages: unknown[] = [];
  const failed = await scoreConcepts([concept("a"), concept("b")], [source], {
    modelId: "fake-confidence",
    async generate(input) {
      stages.push("generate");
      assert.equal(input.operation, "propose");
      assert.deepEqual(input.payload, { concepts: [concept("a"), concept("b")], evidence: [source] });
      return { value: { scores: [{ id: "a", score: 82 }, { id: "b", score: 57 }] }, tokens: 734 };
    },
  }, {
    contextCharacters: 12000,
    reserve: async references => {
      stages.push(["reserve", references]);
      return async (outcome, tokens) => { stages.push([outcome, tokens]); };
    },
    persist: async result => { stages.push(result); },
  });
  assert.equal(failed, false);
  assert.deepEqual(stages, [["reserve", ["p1"]], "generate", ["scored", 734], { a: { score: 82 }, b: { score: 57 } }]);
});

test("missing source evidence and an exhausted budget leave concepts unscored", async () => {
  const saved: unknown[] = [];
  const failed = await scoreConcepts([concept("missing", ["none"]), concept("budget")], [source], {
    modelId: "fake-confidence",
    async generate() { assert.fail("There must be a budget reservation before generating."); },
  }, {
    contextCharacters: 12000,
    reserve: async () => { throw new SourceError("rate_limited", 429); },
    persist: async result => { saved.push(result); },
  });
  assert.equal(failed, true);
  assert.deepEqual(saved, [{ missing: { error: "no_source_evidence" } }, { budget: { error: "rate_limited" } }]);
});

test("a malformed score response is charged and the concepts keep a failure reason", async () => {
  const saved: unknown[] = [];
  const failed = await scoreConcepts([concept("a")], [source], {
    modelId: "fake-confidence",
    async generate() { return { value: { scores: [{ id: "a", score: 101 }] }, tokens: 199 }; },
  }, {
    contextCharacters: 12000,
    reserve: async () => async (outcome, tokens) => { saved.push([outcome, tokens]); },
    persist: async result => { saved.push(result); },
  });
  assert.equal(failed, true);
  assert.deepEqual(saved, [["invalid_output", 199], { a: { error: "invalid_output" } }]);
});
