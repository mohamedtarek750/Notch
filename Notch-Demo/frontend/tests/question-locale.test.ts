import { test } from "node:test";
import assert from "node:assert/strict";
import { questionLocale } from "@/features/student/portal/question-locale";

test("the tutor answers in the language of the question, not the interface", () => {
  assert.equal(questionLocale("What is supervised learning?", "ar"), "en");
  assert.equal(questionLocale("ما هو التعلم الموجّه؟", "en"), "ar");
  assert.equal(questionLocale("اشرح لي فكرة الـ overfitting بمثال", "en"), "ar");
  assert.equal(questionLocale("Explain الانحدار in simple words please", "ar"), "en");
  assert.equal(questionLocale("2 + 2 = ?", "ar"), "ar");
  assert.equal(questionLocale("2 + 2 = ?", "en"), "en");
});
