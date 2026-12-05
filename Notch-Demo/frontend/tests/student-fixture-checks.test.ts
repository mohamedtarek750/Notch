import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFixtureAnswer, fixtureQuestion, questions } from "../features/student/live/fixture-checks";

test("each synthetic sub-concept has an answerable question and hint", () => {
  assert.equal(questions.length, 4);
  for (let phase = 0; phase < 4; phase++) {
    const question = fixtureQuestion(phase, false);
    assert.ok(question.prompt && question.hint);
    assert.ok(question.choices.length >= 3);
    assert.equal(evaluateFixtureAnswer(question.answer, question.answer), "correct_independent");
    assert.equal(evaluateFixtureAnswer(question.answer, question.answer, true), "assisted");
    assert.equal(evaluateFixtureAnswer((question.answer + 1) % question.choices.length, question.answer), "incorrect_independent");
  }
});

test("intermediate and whole-concept questions stay fixture-only", () => {
  for (const question of [fixtureQuestion(3, true), fixtureQuestion(4, false)]) {
    assert.ok(question.choices[question.answer]);
    assert.equal(evaluateFixtureAnswer(question.answer, question.answer), "correct_independent");
  }
});
