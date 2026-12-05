// Academic Planner logic: pure functions so date math and filters can be unit tested.
// Every calendar day is the institutional day in Africa/Cairo, whatever the browser's zone.
import type { Copy } from "@/features/student/portal/data";

export const TIMEZONE = "Africa/Cairo";
/** The academic week starts on Saturday (Date.getUTCDay(): Sunday 0 ... Saturday 6). */
export const WEEK_START = 6;
const weekIndex = (utcDay: number) => (utcDay - WEEK_START + 7) % 7;

export type TaskKind = "assignment" | "quiz" | "exam" | "practical";
/** Status as the authoritative record states it. Overdue is derived from the deadline, never stored.
 * "closed": the deadline and any late window have passed; submission tracking is not connected yet. */
export type TaskRecordStatus = "pending" | "submitted" | "graded" | "closed";
export type TaskStatus = TaskRecordStatus | "overdue";

export type PlannerTask = {
  id: string;
  courseId: string;
  course: Copy;
  title: Copy;
  kind: TaskKind;
  /** ISO timestamp with offset. */
  due: string;
  status: TaskRecordStatus;
  href: string;
};

export type PlannerEvent = {
  id: string;
  courseId: string;
  course: Copy;
  title: Copy;
  kind: Copy;
  start: string;
  location?: Copy;
  href: string;
};

export type TaskFilter = "all" | "assignments" | "assessments" | "submitted" | "week";
export const TASK_FILTERS: readonly TaskFilter[] = ["all", "assignments", "assessments", "submitted", "week"];

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The Cairo calendar day (YYYY-MM-DD) of an instant. */
export function cairoDay(value: string | Date): string {
  return dayFormat.format(typeof value === "string" ? new Date(value) : value);
}

const dayNumber = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** Whole calendar days from one Cairo day to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function addDays(day: string, count: number): string {
  return new Date((dayNumber(day) + count) * 86_400_000).toISOString().slice(0, 10);
}

/** Saturday to Friday of the Cairo week that contains `day`. */
export function weekOf(day: string): { start: string; end: string } {
  const weekday = weekIndex(new Date(dayNumber(day) * 86_400_000).getUTCDay());
  const start = addDays(day, -weekday);
  return { start, end: addDays(start, 6) };
}

export const isDone = (task: PlannerTask) => task.status === "submitted" || task.status === "graded";

export function taskStatus(task: PlannerTask, now: Date): TaskStatus {
  if (task.status === "pending" && new Date(task.due).getTime() < now.getTime()) return "overdue";
  return task.status;
}

export type DueLabel =
  | { kind: "overdue" | "today" | "tomorrow" | "submitted" | "graded" | "closed" }
  | { kind: "days"; days: number };

/** What the student needs to know about a deadline, counted in Cairo calendar days. */
export function dueLabel(task: PlannerTask, now: Date): DueLabel {
  const status = taskStatus(task, now);
  if (status !== "pending") return { kind: status };
  const days = daysBetween(cairoDay(now), cairoDay(task.due));
  if (days <= 0) return { kind: "today" };
  if (days === 1) return { kind: "tomorrow" };
  return { kind: "days", days };
}

export function filterTasks(tasks: readonly PlannerTask[], filter: TaskFilter, courseId: string | null, now: Date): PlannerTask[] {
  const week = weekOf(cairoDay(now));
  return tasks.filter(task => {
    if (courseId && task.courseId !== courseId) return false;
    switch (filter) {
      case "assignments": return task.kind === "assignment" || task.kind === "practical";
      case "assessments": return task.kind === "quiz" || task.kind === "exam";
      case "submitted": return isDone(task);
      case "week": {
        const day = cairoDay(task.due);
        return task.status === "pending" && day >= week.start && day <= week.end;
      }
      default: return true;
    }
  });
}

/** Overdue work first, then the nearest deadlines; completed and closed work keeps its place at the end. */
export function sortTasks(tasks: readonly PlannerTask[], now: Date): PlannerTask[] {
  const rank = (task: PlannerTask) => ({ overdue: 0, pending: 1, submitted: 2, graded: 2, closed: 2 })[taskStatus(task, now)];
  return [...tasks].sort((a, b) => rank(a) - rank(b) || a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}

/** The next actionable deadlines that have not passed. */
export function upcomingDeadlines(tasks: readonly PlannerTask[], now: Date, limit = 3): PlannerTask[] {
  return sortTasks(tasks.filter(task => taskStatus(task, now) === "pending"), now).slice(0, limit);
}

/** A month laid out from Saturday: blank cells first, then each Cairo day of the month. */
export function monthGrid(year: number, month: number): { blanks: number; days: string[] } {
  const first = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const blanks = weekIndex(new Date(Date.UTC(year, month, 1)).getUTCDay());
  return { blanks, days: Array.from({ length }, (_, i) => addDays(first, i)) };
}

/** Tasks due and events held on one Cairo day. */
export function onDay(day: string, tasks: readonly PlannerTask[], events: readonly PlannerEvent[]) {
  return {
    tasks: tasks.filter(task => cairoDay(task.due) === day),
    events: events.filter(event => cairoDay(event.start) === day),
  };
}
