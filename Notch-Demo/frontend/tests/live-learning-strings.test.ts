import { test } from "node:test";
import assert from "node:assert/strict";
import { BAND, REASON_AR, pick, reasonText } from "@/features/student/portal/learning/strings";

test("evidence bands are named exactly as D43 and never computed client-side", () => {
  assert.deepEqual(Object.keys(BAND).sort(), ["developing", "insufficient_evidence", "mastered", "not_assessed"]);
  assert.deepEqual(Object.values(BAND).map(pair => pair[0]), ["Not yet assessed", "Insufficient evidence", "Developing", "Mastered"]);
});

test("reason text uses the backend sentence in English and falls back to it when Arabic is missing", () => {
  assert.equal(reasonText("minor_gap", "One prerequisite is still developing.", "en"), "One prerequisite is still developing.");
  assert.equal(reasonText("minor_gap", "One prerequisite is still developing.", "ar"), "One prerequisite is still developing.");
  assert.equal(reasonText("prerequisites_strong", "Prerequisites are strong.", "ar"), REASON_AR.prerequisites_strong);
  assert.equal(reasonText("unknown_code", "Backend text", "ar"), "Backend text");
  for (const code of ["prerequisites_strong", "minor_gap", "low_confidence", "significant_gap", "confirmed_gap", "gap_resolved", "struggle_prerequisite", "struggle_no_prerequisite_gap"]) assert.ok(code in REASON_AR, code);
});

test("missing Arabic falls back to English instead of a guess", () => {
  assert.equal(pick(["Minor gap", null], "ar"), "Minor gap");
  assert.equal(pick(["Mastered", "متقن"], "ar"), "متقن");
});
