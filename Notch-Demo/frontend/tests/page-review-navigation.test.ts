import assert from "node:assert/strict";
import test from "node:test";
import { boundedPage, materialSourceUrl, nextPendingPage } from "../features/instructor/materials/page-review-navigation";

test("the source path encodes course and material IDs independently", () => {
  assert.equal(materialSourceUrl("C 1", "version:2"), "/api/v1/courses/C%201/materials/version%3A2/source");
});

test("review navigation clamps page jumps and cycles through pending rows only", () => {
  const pages = [
    { id: "p1", page: 1, status: "pending" },
    { id: "p2", page: 2, status: "rejected" },
    { id: "p3", page: 3, status: "pending" },
  ] as const;
  assert.equal(boundedPage(0, 3), 1);
  assert.equal(boundedPage(8, 3), 3);
  assert.equal(nextPendingPage([...pages], 1)?.id, "p3");
  assert.equal(nextPendingPage([...pages], 3)?.id, "p1");
  assert.equal(nextPendingPage([pages[1]], 3), undefined);
});
