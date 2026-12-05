import { test } from "node:test";
import assert from "node:assert/strict";
import { createPracticeSession } from "@/services/practice-session";
import type { AttemptRequest, HintRequest, Item } from "@/services/api-types";

const item: Item = { delivery_id: "delivery", objective_id: "objective", kind: "critique", prompt: { en: "Choose the first wrong step", ar: "اختر الخطوة الخاطئة الأولى" }, steps: [{ id: "step_a", text: { en: "Step", ar: "خطوة" } }] };
test("practice uses server delivery/step ids and retries the same attempt sequence after a lost response", async () => {
  const attempts: AttemptRequest[] = [];
  const hints: HintRequest[] = [];
  let sequence = 10;
  const session = createPracticeSession("CET351", {
    next: async () => item,
    attempt: async (_course, body) => { attempts.push(body); if (attempts.length === 1) throw new Error("lost response"); return { event_id: "event", is_correct: false, duplicate: true }; },
    hint: async (_course, body) => { hints.push(body); return { hint: { en: "Look again", ar: "حاول مجددا" }, hint_level: 1, duplicate: false }; },
  }, () => ++sequence);
  assert.equal(await session.next(), item);
  await session.hint();
  await assert.rejects(session.answer("step_a"), /lost response/);
  await session.answer("step_a");
  assert.deepEqual(attempts, [
    { delivery_id: "delivery", client_sequence: 12, selected_option_id: "step_a", context: "practice" },
    { delivery_id: "delivery", client_sequence: 12, selected_option_id: "step_a", context: "practice" },
  ]);
  assert.deepEqual(hints, [{ delivery_id: "delivery", client_sequence: 11 }]);
});

test("hint retry preserves sequence; new hint advances; unknown answers contain no selected text", async () => {
  const hints: HintRequest[] = [];
  const attempts: AttemptRequest[] = [];
  let sequence = 0;
  const session = createPracticeSession("course", {
    next: async () => item,
    attempt: async (_c, body) => { attempts.push(body); return { event_id: "event", is_correct: false, duplicate: false }; },
    hint: async (_c, body) => { hints.push(body); if (hints.length === 1) throw new Error("offline"); return { hint_level: 1, duplicate: true }; },
  }, () => ++sequence);
  await session.next();
  await assert.rejects(session.hint(), /offline/);
  await session.hint();
  await session.hint();
  assert.deepEqual(hints.map(h => h.client_sequence), [1, 1, 2]);
  await session.answer(null);
  assert.deepEqual(attempts, [{ delivery_id: "delivery", client_sequence: 3, unknown: true, context: "practice" }]);
});
