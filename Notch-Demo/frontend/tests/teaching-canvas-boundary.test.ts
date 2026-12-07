import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCanvasInteraction as frontendInteraction,
  validateTeaching as frontendValidation,
} from "../services/teaching-canvas-core";
import {
  applyCanvasInteraction as engineInteraction,
  validateTeaching as engineValidation,
} from "../../../engine/src/teaching-canvas";

test("the engine re-exports the browser-safe shared teaching-canvas implementation", () => {
  assert.equal(engineInteraction, frontendInteraction);
  assert.equal(engineValidation, frontendValidation);
});