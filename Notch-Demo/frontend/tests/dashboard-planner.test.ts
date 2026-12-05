import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, cairoDay, daysBetween, dueLabel, filterTasks, monthGrid, onDay, sortTasks, taskStatus,
  upcomingDeadlines, weekOf, type PlannerTask,
} from "@/features/student/dashboard/planner-model";

const task = (id: string, due: string, extra: Partial<PlannerTask> = {}): PlannerTask => ({
  id, courseId: "c1", course: ["Course", "مقرر"], title: [id, id], kind: "assignment", due, status: "pending", href: "#", ...extra,
});
// Tuesday 24 November 2026, 10:00 in Cairo (UTC+2).
const now = new Date("2026-11-24T08:00:00Z");

test("days are counted in Cairo, not in the browser's or UTC's calendar", () => {
  assert.equal(cairoDay("2026-11-24T22:30:00Z"), "2026-11-25");
  assert.equal(cairoDay("2026-11-24T21:59:00Z"), "2026-11-24");
  assert.equal(daysBetween("2026-11-30", "2026-12-02"), 2);
  assert.equal(daysBetween("2026-12-02", "2026-11-30"), -2);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("weeks run Saturday to Friday", () => {
  assert.deepEqual(weekOf("2026-11-24"), { start: "2026-11-21", end: "2026-11-27" });
  assert.deepEqual(weekOf("2026-11-27"), { start: "2026-11-21", end: "2026-11-27" });
  assert.deepEqual(weekOf("2026-11-28"), { start: "2026-11-28", end: "2026-12-04" });
  assert.deepEqual(weekOf("2026-11-30"), { start: "2026-11-28", end: "2026-12-04" });
});

test("due labels use calendar days and overdue is derived, not stored", () => {
  assert.deepEqual(dueLabel(task("a", "2026-11-24T20:00:00+02:00"), now), { kind: "today" });
  assert.deepEqual(dueLabel(task("b", "2026-11-25T00:30:00+02:00"), now), { kind: "tomorrow" });
  assert.deepEqual(dueLabel(task("c", "2026-11-27T09:00:00+02:00"), now), { kind: "days", days: 3 });
  assert.deepEqual(dueLabel(task("d", "2026-11-24T09:00:00+02:00"), now), { kind: "overdue" });
  assert.equal(taskStatus(task("e", "2026-11-20T09:00:00+02:00", { status: "submitted" }), now), "submitted");
});

test("filters cover type, completion, this week and course", () => {
  const tasks = [
    task("assignment", "2026-11-26T18:00:00+02:00"),
    task("quiz", "2026-11-26T11:00:00+02:00", { kind: "quiz" }),
    task("exam", "2026-12-02T10:00:00+02:00", { kind: "exam", courseId: "c2" }),
    task("done", "2026-11-25T18:00:00+02:00", { status: "submitted" }),
  ];
  const ids = (list: PlannerTask[]) => list.map(t => t.id).sort();
  assert.deepEqual(ids(filterTasks(tasks, "all", null, now)), ["assignment", "done", "exam", "quiz"]);
  assert.deepEqual(ids(filterTasks(tasks, "assignments", null, now)), ["assignment", "done"]);
  assert.deepEqual(ids(filterTasks(tasks, "assessments", null, now)), ["exam", "quiz"]);
  assert.deepEqual(ids(filterTasks(tasks, "submitted", null, now)), ["done"]);
  assert.deepEqual(ids(filterTasks(tasks, "week", null, now)), ["assignment", "quiz"]);
  assert.deepEqual(ids(filterTasks(tasks, "all", "c2", now)), ["exam"]);
});

test("overdue work comes first, completed work last, and upcoming skips both", () => {
  const tasks = [
    task("later", "2026-11-30T10:00:00+02:00"),
    task("done", "2026-11-25T10:00:00+02:00", { status: "graded" }),
    task("late", "2026-11-23T10:00:00+02:00"),
    task("soon", "2026-11-25T10:00:00+02:00"),
  ];
  assert.deepEqual(sortTasks(tasks, now).map(t => t.id), ["late", "soon", "later", "done"]);
  assert.deepEqual(upcomingDeadlines(tasks, now, 3).map(t => t.id), ["soon", "later"]);
});

test("month grid starts on Saturday and day lookup uses Cairo days", () => {
  const november = monthGrid(2026, 10);
  assert.equal(november.blanks, 1); // 1 November 2026 is a Sunday
  assert.equal(november.days.length, 30);
  assert.equal(november.days[0], "2026-11-01");
  assert.equal(monthGrid(2026, 11).blanks, 3); // 1 December 2026 is a Tuesday
  assert.equal(monthGrid(2026, 7).blanks, 0); // 1 August 2026 is a Saturday
  const found = onDay("2026-11-25", [task("x", "2026-11-24T23:30:00+02:00"), task("y", "2026-11-24T22:30:00Z")], []);
  assert.deepEqual(found.tasks.map(t => t.id), ["y"]);
});

test("closed work is neither due, submitted nor upcoming, and practicals count as assignments", () => {
  const tasks = [
    task("closed", "2026-11-20T10:00:00+02:00", { status: "closed" }),
    task("lab", "2026-11-26T10:00:00+02:00", { kind: "practical" }),
    task("quiz", "2026-11-26T11:00:00+02:00", { kind: "quiz" }),
  ];
  const ids = (list: PlannerTask[]) => list.map(t => t.id).sort();
  assert.deepEqual(dueLabel(tasks[0], now), { kind: "closed" });
  assert.equal(taskStatus(tasks[0], now), "closed");
  assert.deepEqual(ids(filterTasks(tasks, "submitted", null, now)), []);
  assert.deepEqual(ids(filterTasks(tasks, "assignments", null, now)), ["closed", "lab"]);
  assert.deepEqual(ids(filterTasks(tasks, "assessments", null, now)), ["quiz"]);
  assert.deepEqual(ids(filterTasks(tasks, "week", null, now)), ["lab", "quiz"]);
  assert.deepEqual(sortTasks(tasks, now).map(t => t.id), ["lab", "quiz", "closed"]);
  assert.deepEqual(upcomingDeadlines(tasks, now).map(t => t.id), ["lab", "quiz"]);
});
