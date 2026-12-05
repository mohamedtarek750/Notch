import { api } from "@/services/api-client";
import type { BankItem, Bilingual } from "@/services/api-types";
import { checkKeys, type Copy, type Question } from "./data";
import { fullFeedback } from "./store";

const copy = (text: Bilingual): Copy => [text.en, text.ar];
const empty: Copy = ["", ""];
const unavailableChecks = Object.fromEntries(checkKeys.map((key) => [key, { status: "na", note: empty }])) as Question["validation"];

/** Adapt the server's approved items for the demo's repository and preview. */
export function liveQuestion(courseId: string, item: BankItem): Question {
  const source = item.sources[0];
  return {
    id: item.id, bank: item.bank, type: item.kind, difficulty: item.difficulty, lang: "both", status: "approved",
    text: copy(item.stem), options: item.options.map((option) => ({
      id: option.id, text: copy(option.label), correct: option.id === item.key,
    })),
    answer: empty, pairs: [], explanation: copy(item.feedback),
    hint: item.hints.length ? copy(item.hints[0]) : empty, steps: item.steps.map(copy),
    conceptIds: [item.concept_id], source: { lectureId: source?.version_id ?? "", slide: source?.page ?? 0, snippet: empty },
    validation: unavailableChecks, bloom: "remember", marks: 0, seed: 0,
    feedback: { ...fullFeedback, steps: false, hints: item.hints.length > 0, explainWrong: false },
    createdAt: item.created_at, live: { courseId, sources: item.sources },
  };
}

export async function loadQuestions(courseId: string, isCurrent: () => boolean) {
  const questions: Question[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.bankItems(courseId, cursor);
    if (!isCurrent()) return [];
    questions.push(...page.items.map((item) => liveQuestion(courseId, item)));
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return questions;
}
