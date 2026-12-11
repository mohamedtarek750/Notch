import type { ComposableTeachingCanvas, TeachingSession, TeachingState } from "@/services/api-types";

type Turn = TeachingSession["turns"][number];

/** What prompted a teacher segment; the kind is the teaching action that requested it. */
export const SEGMENT_LABELS: Record<string, [string, string]> = {
  introduction: ["Introduction", "المقدمة"],
  continue: ["Next segment", "الجزء التالي"],
  ask: ["Answer to your question", "إجابة سؤالك"],
  respond: ["Feedback on your response", "تعليق على إجابتك"],
  return: ["Back to the objective", "العودة إلى الهدف"],
};
const OTHER_SEGMENT: [string, string] = ["Teaching segment", "جزء تدريس"];

export type TimelineEntry = { index: number; turn: Turn; label: [string, string] };

/** The session timeline: every teacher segment in order. Student and status turns are not steps. */
export function timelineEntries(turns: TeachingSession["turns"]): TimelineEntry[] {
  return turns.filter(turn => turn.role === "teacher")
    .map((turn, index) => ({ index, turn, label: SEGMENT_LABELS[turn.kind] ?? OTHER_SEGMENT }));
}

/**
 * The segment on screen. A revisited segment belongs to the session version it was chosen in: once the session
 * changes (a new segment arrives or an action is saved), the view returns to the latest segment.
 */
export function shownSegment(entries: TimelineEntry[], view: { at: string; index: number } | null, updatedAt: string | undefined) {
  const latest = entries.at(-1) ?? null;
  if (!view || view.at !== updatedAt) return { entry: latest, revisiting: false };
  const chosen = entries[view.index];
  return chosen && chosen !== latest ? { entry: chosen, revisiting: true } : { entry: latest, revisiting: false };
}

/** Status turns the server writes, as the learner reads them (English, Arabic). Unknown kinds keep their text. */
export const STATUS_TEXT: Record<string, [string, string]> = {
  interrupted: ["You interrupted the segment being prepared.", "قاطعت الجزء الذي كان قيد التحضير."],
  detour_start: ["You started a short check of a prerequisite.", "بدأت فحصاً قصيراً لمتطلب سابق."],
  detour_declined: ["You chose to keep learning here.", "اخترت أن تتابع التعلّم هنا."],
  detour_return: ["You came back from the prerequisite check.", "عدت من فحص المتطلب السابق."],
};
export function statusText(turn: Turn): [string, string] | null {
  if (turn.kind === "checkpoint") {
    const correct = (turn as Turn & { is_correct?: boolean }).is_correct;
    return correct ? ["Checkpoint answered correctly.", "أُجيب عن سؤال التحقق إجابة صحيحة."]
      : ["Checkpoint answered; the answer was not correct.", "أُجيب عن سؤال التحقق، والإجابة غير صحيحة."];
  }
  return STATUS_TEXT[turn.kind] ?? null;
}

/** The teaching state the server reports, as the learner reads it (English, Arabic). */
export const STATE_LABELS: Record<TeachingState, [string, string]> = {
  initializing: ["Preparing the lesson", "تحضير الدرس"],
  explaining: ["Explaining", "شرح"],
  demonstrating: ["Worked demonstration", "عرض مثال محلول"],
  exploring: ["Exploring", "استكشاف"],
  awaiting_response: ["Waiting for your answer", "بانتظار إجابتك"],
  feedback: ["Feedback", "تعليق على إجابتك"],
  assessing: ["Graded checkpoint", "سؤال تحقق محسوب"],
  remediating: ["Reviewing a prerequisite", "مراجعة متطلب سابق"],
  completed: ["Finished", "انتهى"],
};

/** Components of a board whose reveal step has been opened, with their original index; no reveal order shows all. */
export function revealedPrimitives(canvas: ComposableTeachingCanvas, revealed: number) {
  return canvas.primitives.map((part, index) => ({ part, index })).filter(({ part }) => (part.reveal ?? 0) <= revealed);
}
