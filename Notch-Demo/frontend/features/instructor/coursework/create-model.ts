import type { CourseworkQuestion } from "@/features/instructor/portal/data";

export function courseworkForCourse<T extends { courseId: string }>(items: T[], courseId: string) {
  return items.filter((item) => item.courseId === courseId);
}

export function filterCourseworkKind<T extends { a: { kind: string } }>(items: T[], kind: string) {
  return kind === "all" ? items : items.filter((item) => item.a.kind === kind);
}

export function addBankReference(items: CourseworkQuestion[], item: CourseworkQuestion) {
  if (items.some((current) => current.source === "bank" && current.sourceId === item.sourceId)) return items;
  return [...items, item];
}

export function moveQuestion(items: CourseworkQuestion[], id: string, delta: -1 | 1) {
  const from = items.findIndex((item) => item.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function totalQuestionMarks(items: CourseworkQuestion[]) {
  return items.reduce((total, item) => total + (Number.isFinite(item.marks) && item.marks > 0 ? item.marks : 0), 0);
}

export function validQuestionMarks(value: number) {
  return Number.isFinite(value) && value >= 1 && value <= 1000;
}

export function eligibleQuestions<T extends { status: string }>(items: T[]) {
  return items.filter((item) => item.status === "approved");
}

/** Live mode: whether the create page can show its form for the course in the address. The form saves to the
 * course selected in the portal, so the page waits until that selection matches the address. */
export function liveCreateState(courseIds: readonly string[], selectedId: string | undefined, courseId: string): "missing" | "selecting" | "ready" {
  if (!courseIds.includes(courseId)) return "missing";
  return selectedId === courseId ? "ready" : "selecting";
}
