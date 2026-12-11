import type { TeachingSession } from "@/services/api-types";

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
