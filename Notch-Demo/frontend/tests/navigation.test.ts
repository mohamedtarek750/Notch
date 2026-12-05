import { test } from "node:test";
import assert from "node:assert/strict";
import { visiblePortals } from "@/lib/routes";

test("advisor-only fixture has no instructor or student capabilities in portal navigation", () => {
  assert.deepEqual(visiblePortals("advisor").map(portal => portal.role), ["advisor"]);
  assert.deepEqual(visiblePortals("demo").map(portal => portal.role), ["demo", "student", "instructor", "advisor"]);
});

test("the Admin Portal is listed only for administrators", () => {
  assert.deepEqual(visiblePortals("admin").map(portal => portal.role), ["admin"]);
  for (const role of ["demo", "student", "instructor", "advisor"] as const) {
    assert.ok(!visiblePortals(role).some(portal => portal.role === "admin"), role);
  }
});
