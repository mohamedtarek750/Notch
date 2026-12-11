import { test } from "node:test";
import assert from "node:assert/strict";
import { explanationDefaults } from "../features/student/portal/learning/preference-defaults";
import { allQuestions, chooseAnswer, resetAnswer, skipUnanswered, steps, unseen } from "../features/student/live/onboarding-questions";

const question = (key: string) => allQuestions.find(q => q.key === key)!;

test("onboarding asks the new questions and keeps every earlier one", () => {
  const keys = allQuestions.map(q => q.key);
  for (const key of ["interface_language", "learning_language", "practice_language", "presentations", "explanation_detail",
    "activities", "guidance", "learning_goals", "session_duration", "study_organization"]) assert.ok(keys.includes(key as never), key);
  assert.ok(question("learning_language").choices.some(c => c.value === "egyptian_arabic"));
  assert.match(question("learning_language").note ?? "", /Graded questions stay in their approved Arabic or English/);
  assert.equal(steps[1].questions[0].key, "presentations");
});

test("unanswered questions on a step are recorded as skipped, never sent empty", () => {
  const step = steps[2].questions;
  const draft = skipUnanswered({ activities: [], guidance: "balanced" }, step);
  assert.deepEqual(draft, { guidance: "balanced", skipped: ["activities"] });
  assert.equal(unseen(draft, step), false);
  assert.equal(unseen({}, step), true);
});

test("answering a skipped question un-skips it, and resetting returns it to automatic", () => {
  const guidance = question("guidance");
  const answered = chooseAnswer({ skipped: ["guidance", "activities"] }, guidance, "independent");
  assert.deepEqual(answered, { skipped: ["activities"], guidance: "independent" });
  assert.deepEqual(chooseAnswer({ skipped: ["guidance"] }, guidance, "recommended"), { guidance: "recommended" });
  assert.deepEqual(resetAnswer(answered, guidance), { skipped: ["activities", "guidance"] });
  const activities = question("activities");
  assert.deepEqual(chooseAnswer({ activities: ["interactive_labs"] }, activities, "automatic").activities, ["automatic"]);
});

test("Egyptian Arabic lessons start in Arabic; a skipped language lets NOTCH decide", () => {
  assert.deepEqual(explanationDefaults({ learning_language: "egyptian_arabic" }), { detail: "standard", language: "ar" });
  assert.deepEqual(explanationDefaults({ skipped: ["learning_language"] }), { detail: "standard", language: "" });
});
