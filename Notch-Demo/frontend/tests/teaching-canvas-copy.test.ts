import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The frontend keeps its own copy because the Vercel build cannot reach engine/.
test("the frontend teaching canvas is the same code as the engine's", () => {
  const engine = readFileSync(new URL("../../../engine/src/teaching-canvas.ts", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../services/teaching-canvas-core.ts", import.meta.url), "utf8");
  // The copy is the engine file with a two-line comment header.
  const body = copy.split("\n").slice(2).join("\n");
  assert.equal(body, engine, "Copy engine/src/teaching-canvas.ts into services/teaching-canvas-core.ts again");
});
