import { test } from "node:test";
import assert from "node:assert/strict";
import { SEMESTERS, termLabel } from "@/lib/academic-term";

test("term labels come from the stored semester and year, in English and Arabic", () => {
  assert.equal(termLabel({ semester: "fall", year: 2026 }, "en"), "Fall 2026");
  assert.equal(termLabel({ semester: "spring", year: 2026 }, "en"), "Spring 2026");
  assert.equal(termLabel({ semester: "summer", year: 2025 }, "en"), "Summer 2025");
  assert.equal(termLabel({ semester: "fall", year: 2026 }, "ar"), "خريف 2026");
  assert.equal(termLabel({ semester: "spring", year: 2026 }, "ar"), "ربيع 2026");
  assert.equal(termLabel({ semester: "summer", year: 2026 }, "ar"), "صيف 2026");
  assert.deepEqual(SEMESTERS, ["fall", "spring", "summer"]);
});
