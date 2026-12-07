import assert from "node:assert/strict";
import test from "node:test";
import { plotPresentation } from "../features/student/portal/learning/plot-presentation";

test("plot scales represent negative data and the supplied endpoints without invented zero bounds", () => {
  const p = plotPresentation([[-4, -8], [6, 12]]);
  assert.deepEqual(p.ticksX, [-4, 1, 6]);
  assert.deepEqual(p.ticksY, [-8, 2, 12]);
  assert.equal(p.mapX(-4), 48);
  assert.equal(p.mapY(12), 24);
});
test("constant and single-point plots keep finite coordinates and truthful central ticks", () => {
  const p = plotPresentation([[3, 6]]);
  assert.equal(p.ticksX[1], 3);
  assert.equal(p.ticksY[1], 6);
  assert.equal(p.mapX(3), 210);
  assert.equal(p.mapY(6), 121);
});
test("updated visualization data recalculates the displayed scale", () => {
  assert.equal(plotPresentation([[0,0],[10,20]]).ticksY[2], 20);
  assert.equal(plotPresentation([[0,0],[3,6]]).ticksY[2], 6);
});
