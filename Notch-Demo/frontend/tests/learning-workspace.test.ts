import { test } from "node:test";
import assert from "node:assert/strict";
import type { ConceptState } from "../services/api-types";
import { roadmapState } from "../features/student/portal/learning/roadmap-state";
import { mathSource } from "../features/student/portal/learning/math-source";

const concept = (evidence_band: ConceptState["evidence_band"], n_evidence: number): ConceptState =>
  ({ concept_id: "c", objective_id: "o", label: { en: "C", ar: "C" }, p_mastery: 0.5, n_evidence, evidence_band });

test("roadmap: only graded evidence makes a concept mastered; opening it never does", () => {
  assert.equal(roadmapState(concept("mastered", 6), false), "mastered");
  assert.equal(roadmapState(concept("not_assessed", 0), true), "learning");
  assert.equal(roadmapState(concept("insufficient_evidence", 0), true), "learning");
  assert.equal(roadmapState(concept("developing", 2), false), "learning");
  assert.equal(roadmapState(concept("not_assessed", 0), false), "new");
  // A concept whose sub-concepts were practised is being learned, not mastered.
  assert.equal(roadmapState(concept("not_assessed", 0), false, [concept("developing", 1)]), "learning");
  assert.equal(roadmapState(concept("developing", 3), true, [concept("mastered", 5)]), "learning");
});

test("math: plain formulas become TeX, words and other text stay plain", () => {
  assert.equal(mathSource("f(10) = 20"), "f(10) = 20");
  assert.equal(mathSource("y = 2x"), "y = 2x");
  assert.equal(mathSource("y = 2 * x"), "y = 2 \\cdot  x");
  assert.equal(mathSource("a <= b"), "a \\le  b");
  assert.equal(mathSource("h(x) = \\theta_0 + \\theta_1 x"), "h(x) = \\theta_0 + \\theta_1 x");
  assert.equal(mathSource("y = sin(x)"), "y = \\sin(x)");
  assert.equal(mathSource("price = 50 * size"), null);
  assert.equal(mathSource("السعر = 50"), null);
  assert.equal(mathSource("a & b"), null);
  assert.equal(mathSource(""), null);
});
