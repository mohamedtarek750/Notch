import assert from "node:assert/strict";
import { test } from "node:test";
import { bankSettings, planItems } from "../../reference/tilwa/src/server/question-bank";

// Django builds each question_draft plan itself (apps/staff/bank.py concept_plan) and the engine
// refuses the job as stale_source when the reference plans differently. Settings reach the reference
// from a jsonb column, whose key order differs from the schema; the reference must still plan in
// schema order. apps/staff/tests/test_bank_plan.py checks Django against this same table.
const LIVE_KINDS = { open: 0, choice: 3, critique: 1, transfer: 0 };
const LIVE_LEVELS = { easy: 1, hard: 1, medium: 2 };
const CASES: [Record<string, number>, Record<string, number>, number, number, string[]][] = [
  [LIVE_KINDS, LIVE_LEVELS, 3, 0, ["choice/easy", "choice/medium", "critique/hard"]],
  [LIVE_KINDS, LIVE_LEVELS, 3, 1, ["choice/medium", "choice/hard", "critique/easy"]],
  [LIVE_KINDS, LIVE_LEVELS, 3, 2, ["choice/hard", "choice/easy", "critique/medium"]],
  [LIVE_KINDS, LIVE_LEVELS, 2, 1, ["choice/medium", "choice/easy"]],
  [LIVE_KINDS, LIVE_LEVELS, 1, 0, ["choice/medium"]],
  [{ open: 0, choice: 2, critique: 1, transfer: 1 }, { easy: 1, hard: 1, medium: 1 }, 4, 0,
    ["choice/easy", "choice/easy", "critique/medium", "transfer/hard"]],
  [{ open: 0, choice: 2, critique: 1, transfer: 1 }, { easy: 1, hard: 1, medium: 1 }, 4, 1,
    ["choice/easy", "choice/medium", "critique/hard", "transfer/easy"]],
  [{ open: 0, choice: 1, critique: 1, transfer: 1 }, { easy: 2, hard: 2, medium: 1 }, 2, 1,
    ["choice/hard", "critique/easy"]],
];

test("the reference plans jsonb-ordered settings in schema order, as Django expects", () => {
  for (const [kinds, difficulty, perConcept, offset, expected] of CASES) {
    const settings = bankSettings.parse(JSON.parse(JSON.stringify({ kinds, difficulty, perConcept })));
    assert.deepEqual(
      planItems(settings, offset).map((row) => `${row.kind}/${row.difficulty}`),
      expected,
      JSON.stringify({ kinds, difficulty, perConcept, offset }),
    );
  }
});
