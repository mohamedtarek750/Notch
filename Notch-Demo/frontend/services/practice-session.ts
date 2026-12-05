import { api, type ApiClient } from "./api-client";
import type { AttemptRequest, AttemptResult, HintRequest, Item, PracticeRequest } from "./api-types";

// Ephemeral identifiers only: no browser persistence and no elapsed-time payload.
let lastSequence = 0;
export function itemChoices(item: Item) {
  if (item.kind !== "critique") return item.options ?? [];
  if (!item.options?.length) return item.steps ?? [];
  return item.options.map(option => item.steps?.find(step => step.id === option.id) ?? option);
}

export function separateWorkedSteps(item: Item) {
  if (item.kind !== "critique" || !item.steps?.length) return [];
  return itemChoices(item).some(option => item.steps?.some(step => step.id === option.id)) ? [] : item.steps;
}
export function nextClientSequence() {
  lastSequence = Math.max(Date.now() * 1000, lastSequence + 1);
  return lastSequence;
}

export function createPracticeSession(courseId: string, client: Pick<ApiClient, "next" | "attempt" | "hint"> = api, sequence = nextClientSequence) {
  let item: Item | null = null;
  let attempt: AttemptRequest | null = null;
  let hint: HintRequest | null = null;
  let result: AttemptResult | null = null;
  let busy = false;

  async function run<T>(operation: () => Promise<T>) {
    if (busy) throw new Error("A practice request is already in progress.");
    busy = true;
    try { return await operation(); } finally { busy = false; }
  }
  return {
    next: (input: PracticeRequest = {}) => run(async () => {
      if ((attempt && !result) || hint) throw new Error("Retry the pending request before continuing.");
      const next = await client.next(courseId, input);
      item = next;
      attempt = null;
      result = null;
      return next;
    }),
    answer: (optionId: string | null) => run(async () => {
      if (!item) throw new Error("Start practice before answering.");
      if (hint) throw new Error("Retry the pending hint first.");
      if (result) return result;
      if (!attempt) {
        const choices = itemChoices(item);
        if (optionId !== null && !choices?.some(c => c.id === optionId)) throw new Error("Choose an offered option or step.");
        attempt = { delivery_id: item.delivery_id, client_sequence: sequence(), ...(optionId === null ? { unknown: true } : { selected_option_id: optionId }), context: "practice" };
      }
      result = await client.attempt(courseId, attempt);
      return result;
    }),
    hint: () => run(async () => {
      if (!item || attempt) throw new Error("Hints are available before answering.");
      hint ??= { delivery_id: item.delivery_id, client_sequence: sequence() };
      const response = await client.hint(courseId, hint);
      hint = null;
      return response;
    }),
    hasPendingAttempt: () => !!attempt && !result,
    hasPendingHint: () => !!hint,
  };
}
