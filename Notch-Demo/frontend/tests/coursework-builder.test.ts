import { test } from "node:test";
import assert from "node:assert/strict";
import type { CourseworkQuestion } from "@/features/instructor/portal/data";
import { addBankReference, courseworkForCourse, eligibleQuestions, filterCourseworkKind, moveQuestion, totalQuestionMarks, validQuestionMarks } from "@/features/instructor/coursework/create-model";

const question = (id: string, marks: number, source: CourseworkQuestion["source"] = "bank"): CourseworkQuestion => ({
  id,
  source,
  ...(source === "bank" ? { sourceId: id } : {}),
  text: [id, id],
  type: "Multiple choice",
  marks,
});

test("coursework selection stays isolated to the requested course and type filter", () => {
  const items = [{ courseId: "python", kind: "quiz", a: { kind: "quiz" } }, { courseId: "math", kind: "assignment", a: { kind: "assignment" } }];
  assert.deepEqual(courseworkForCourse(items, "python"), [items[0]]);
  assert.deepEqual(filterCourseworkKind(items, "quiz"), [items[0]]);
  assert.deepEqual(filterCourseworkKind(items, "all"), items);
});

test("only approved Question Bank items are eligible", () => {
  assert.deepEqual(eligibleQuestions([{ id: "ok", status: "approved" }, { id: "waiting", status: "pending" }]).map((item) => item.id), ["ok"]);
});

test("bank question references prevent duplicate selection without changing the source", () => {
  const original = question("Q-1", 3);
  const selected = addBankReference([], original);
  assert.equal(addBankReference(selected, original).length, 1);
  assert.equal(original.marks, 3);
  assert.equal(selected[0].sourceId, original.id);
});

test("questions reorder by adjacent accessible moves and marks total accurately", () => {
  const items = [question("one", 2), question("two", 5, "manual")];
  assert.deepEqual(moveQuestion(items, "two", -1).map((item) => item.id), ["two", "one"]);
  assert.equal(moveQuestion(items, "one", -1), items);
  assert.equal(totalQuestionMarks(items), 7);
});

test("question marks must be finite and within the supported range", () => {
  assert.equal(validQuestionMarks(1), true);
  assert.equal(validQuestionMarks(1000), true);
  assert.equal(validQuestionMarks(0), false);
  assert.equal(validQuestionMarks(Number.NaN), false);
});
