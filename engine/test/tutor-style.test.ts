import assert from "node:assert/strict";
import { test } from "node:test";
import { errors, load } from "../src/schemas";
import { focusConcept, tutorStyle } from "../src/tutor-style";

const BASE = {
  locale: "en",
  question: "q",
  strictness: "hints-then-answer",
  course_ids: ["CET351"],
  mastery_context: [],
  preferences: { presentation: "short" },
};

test("D44: tutor payload accepts optional style and objective_id and rejects other styles", () => {
  const schema = load("tutor_answer", "payload");
  assert.deepEqual(errors(BASE, schema), []);
  assert.deepEqual(errors({ ...BASE, style: "analogy", objective_id: "c:x" }, schema), []);
  assert.deepEqual(errors({ ...BASE, style: "default", objective_id: null }, schema), []);
  assert.notDeepEqual(errors({ ...BASE, style: "poetic" }, schema), []);
  assert.notDeepEqual(errors({ ...BASE, objective_id: "x".repeat(161) }, schema), []);
});

test("D44: every explanation style is distinct; default keeps the learner presentation", () => {
  const styles = ["analogy", "step_by_step", "worked_example", "real_world", "summary"].map((s) => tutorStyle(s, "short"));
  assert.equal(new Set(styles).size, styles.length);
  assert.notEqual(tutorStyle("analogy", "short"), tutorStyle("real_world", "short"));
  assert.equal(tutorStyle("default", "steps"), "step-by-step");
  assert.equal(tutorStyle(undefined, "example"), "worked-example");
});

test("focus concept comes from the published graph by bank or bare id, else none", () => {
  const graph = { concepts: [{ id: "k1", label: { ar: "تعلم", en: "Learning" }, evidenceIds: [] }], edges: [] };
  assert.deepEqual(focusConcept(graph, "c:k1"), { id: "k1", label: { ar: "تعلم", en: "Learning" } });
  assert.deepEqual(focusConcept(graph, "k1"), { id: "k1", label: { ar: "تعلم", en: "Learning" } });
  assert.equal(focusConcept(graph, "c:missing"), undefined);
  assert.equal(focusConcept(undefined, "c:k1"), undefined);
  assert.equal(focusConcept(graph, null), undefined);
});

test("D-LS3: the tutor payload accepts Egyptian Arabic as the only dialect", () => {
  const schema = load("tutor_answer", "payload");
  assert.deepEqual(errors({ ...BASE, locale: "ar", dialect: "egyptian" }, schema), []);
  assert.notDeepEqual(errors({ ...BASE, locale: "ar", dialect: "levantine" }, schema), []);
  assert.notDeepEqual(errors({ ...BASE, locale: "ar", dialect: "" }, schema), []);
});
