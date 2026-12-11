import { test } from "node:test";
import assert from "node:assert/strict";
import { LABS, LAB_IDS, isLabId, normalizeParams } from "../services/labs";

test("every lab gives the same frames for the same parameters (D-LS4: deterministic, no generated code)", () => {
  for (const id of LAB_IDS) {
    const lab = LABS[id];
    const params = Object.fromEntries(lab.params.map(param => [param.name, param.default]));
    const first = lab.run(params), second = lab.run({ ...params });
    assert.deepEqual(first, second, id);
    assert.ok(first.length >= 2, id);
    for (const frame of first) {
      for (const series of frame.series) assert.ok(series.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(y) <= 1e6), `${id}:${series.id}`);
      assert.ok(frame.readings.every(reading => Number.isFinite(reading.value)), id);
    }
    assert.match(lab.describe(first[0], 0, "en"), /\d/);
    assert.match(lab.describe(first[0], 0, "ar"), /[؀-ۿ]/);
  }
  assert.equal(isLabId("function-derivative"), true);
  assert.equal(isLabId("eval"), false);
});

test("parameters are clamped to their bounds, snapped to their step and unknown keys are dropped", () => {
  const lab = LABS["function-derivative"];
  const params = normalizeParams(lab.params, { family: "javascript:alert(1)", a: 99, b: -0.3, x0: Number.NaN, h: 0.123, extra: "x" });
  assert.deepEqual(params, { family: "polynomial", a: 3, b: -0.5, c: 0, x0: 1, h: 0.1 });
  assert.deepEqual(lab.run({ a: 99 }), lab.run({ a: 3 }));
});

test("function lab: secant slopes approach the derivative as h halves", () => {
  const frames = LABS["function-derivative"].run({ family: "polynomial", a: 1, b: 0, c: 0, x0: 1, h: 1 });
  const reading = (frame: typeof frames[number], index: number) => frame.readings[index].value;
  assert.deepEqual(frames.map(frame => reading(frame, 0)), [1, 0.5, 0.25, 0.125, 0.0625]);
  // f(x) = x², f'(1) = 2; the secant slope is 2 + h.
  assert.deepEqual(frames.map(frame => reading(frame, 1)), [3, 2.5, 2.25, 2.125, 2.063]);
  assert.ok(frames.every(frame => reading(frame, 2) === 2));
  const sine = LABS["function-derivative"].run({ family: "sine", a: 2, b: 1, c: 0, x0: 0, h: 1 });
  assert.equal(sine[0].readings[2].value, 2);
});

test("activation lab: each gradient step follows w ← w − η·∂L/∂w and lowers the loss for a small rate", () => {
  const frames = LABS["activation-gradient"].run({ activation: "sigmoid", w0: -1, x: 1, target: 0.8, rate: 1, steps: 6 });
  assert.equal(frames.length, 7);
  const values = frames.map(frame => Object.fromEntries(frame.readings.map(reading => [reading.label.en, reading.value])));
  for (let i = 1; i < values.length; i++) {
    assert.ok(Math.abs(values[i]["Weight w"] - (values[i - 1]["Weight w"] - 1 * values[i - 1]["Gradient ∂L/∂w"])) < 1e-3, `step ${i}`);
    assert.ok(values[i].Loss < values[i - 1].Loss, `loss falls at step ${i}`);
  }
  // ReLU with a negative pre-activation has zero gradient: the weight cannot move (a dead unit).
  const dead = LABS["activation-gradient"].run({ activation: "relu", w0: -1, x: 1, target: 0.8, rate: 1, steps: 3 });
  assert.ok(dead.every(frame => frame.readings[1].value === -1 && frame.readings[4].value === 0));
});
