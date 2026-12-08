import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { Idle, idleEnabled, signalWake, wakeStamp } from "../src/wake";

let dir = "";
const saved = { file: process.env.NOTCH_WAKE_FILE, after: process.env.NOTCH_IDLE_AFTER_SECONDS };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wake-"));
  process.env.NOTCH_WAKE_FILE = join(dir, "sub", "wake");
  process.env.NOTCH_IDLE_AFTER_SECONDS = "60";
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  if (saved.file === undefined) delete process.env.NOTCH_WAKE_FILE; else process.env.NOTCH_WAKE_FILE = saved.file;
  if (saved.after === undefined) delete process.env.NOTCH_IDLE_AFTER_SECONDS; else process.env.NOTCH_IDLE_AFTER_SECONDS = saved.after;
});

/** A clock whose sleep advances time and can run a hook at a given moment. */
function fakeClock(hooks: Record<number, () => void> = {}) {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
      hooks[now]?.();
    },
    get time() {
      return now;
    },
  };
}

test("disabled unless both the wake file and the idle window are set", () => {
  assert.equal(idleEnabled(), true);
  process.env.NOTCH_IDLE_AFTER_SECONDS = "0";
  assert.equal(idleEnabled(), false);
  delete process.env.NOTCH_WAKE_FILE;
  process.env.NOTCH_IDLE_AFTER_SECONDS = "60";
  assert.equal(idleEnabled(), false);
});

test("signalWake creates and touches the file; a missing file reads as 0", () => {
  assert.equal(wakeStamp(), 0);
  signalWake();
  assert.ok(wakeStamp() > 0);
});

test("while active, nap returns after the poll interval", async () => {
  const clock = fakeClock();
  const idle = new Idle(async () => false, () => {}, clock);
  await idle.nap(5000);
  assert.equal(clock.time, 5000);
});

test("when quiet and nothing pending, nap waits for the wake file and calls onIdle once", async () => {
  let idled = 0;
  const clock = fakeClock({ 70000: () => signalWake() });
  const idle = new Idle(async () => false, () => idled++, clock);
  idle.activeAt = -61000;
  await idle.nap(5000);
  assert.equal(idled, 1);
  assert.equal(clock.time, 70000);
});

test("pending work keeps the lane active", async () => {
  let asked = 0;
  const clock = fakeClock();
  const idle = new Idle(async () => (asked++, true), () => assert.fail("must not go idle"), clock);
  idle.activeAt = -61000;
  await idle.nap(5000);
  assert.equal(asked, 1);
  assert.equal(clock.time, 5000);
  assert.equal(idle.quiet(), false);
});

test("a failing pending check counts as busy", async () => {
  const clock = fakeClock();
  const idle = new Idle(async () => { throw new Error("db down"); }, () => assert.fail("must not go idle"), clock);
  idle.activeAt = -61000;
  await idle.nap(5000);
  assert.equal(clock.time, 5000);
});

test("a wake signal cuts an active nap short", async () => {
  const clock = fakeClock({ 2000: () => signalWake() });
  const idle = new Idle(async () => false, () => {}, clock);
  await idle.nap(5000);
  assert.equal(clock.time, 2000);
});

test("a signal sent from onIdle does not wake the same lane", async () => {
  const clock = fakeClock({ 9000: () => signalWake() });
  const idle = new Idle(async () => false, () => signalWake(), clock);
  idle.activeAt = -61000;
  await idle.nap(5000);
  assert.equal(clock.time, 9000);
});
