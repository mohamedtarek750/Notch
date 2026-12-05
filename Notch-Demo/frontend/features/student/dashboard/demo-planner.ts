// Demo mode only: maps the portal's labelled sample records onto the planner's types.
// Live mode never imports these records; it shows the "no source connected" state instead.
import { assignments, courseHref, courses, events, type CourseId } from "@/features/student/portal/data";
import type { PlannerEvent, PlannerTask, TaskKind } from "./planner-model";

/** The demo calendar's fixed "today": 24 November 2026, 10:00 Cairo. */
export const DEMO_NOW = new Date("2026-11-24T10:00:00+02:00");

const courseTitle = (id: CourseId) => courses.find(c => c.id === id)!.title;
const kindOf = (english: string): TaskKind | null =>
  english === "Assignment" ? "assignment" : english === "Quiz" ? "quiz" : english === "Exam" ? "exam" : null;

export function demoPlanner(submissions: Record<string, unknown>): { tasks: PlannerTask[]; events: PlannerEvent[] } {
  const tasks: PlannerTask[] = assignments
    .filter(a => a.weight === 20)
    .map(a => ({
      id: a.id,
      courseId: a.courseId,
      course: courseTitle(a.courseId),
      title: a.title,
      kind: "assignment",
      due: a.due,
      status: submissions[a.id] ? "submitted" : a.status,
      href: courseHref(a.courseId, "submissions"),
    }));
  const assessments: PlannerTask[] = events.flatMap(e => {
    const kind = kindOf(e.kind[0]);
    return kind && kind !== "assignment"
      ? [{ id: e.id, courseId: e.courseId, course: courseTitle(e.courseId), title: e.title, kind, due: e.start, status: "pending" as const, href: courseHref(e.courseId, "submissions") }]
      : [];
  });
  const sessions: PlannerEvent[] = events
    .filter(e => !kindOf(e.kind[0]))
    .map(e => ({
      id: e.id,
      courseId: e.courseId,
      course: courseTitle(e.courseId),
      title: e.title,
      kind: e.kind,
      start: e.start,
      location: e.location,
      href: courseHref(e.courseId, e.kind[0] === "Lab" ? "labs" : "lectures"),
    }));
  return { tasks: [...tasks, ...assessments], events: sessions };
}
