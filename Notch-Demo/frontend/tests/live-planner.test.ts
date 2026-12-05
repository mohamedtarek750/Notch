import { test } from "node:test";
import assert from "node:assert/strict";
import { livePlanner } from "@/features/student/dashboard/live-planner";
import { plannerQuery } from "@/services/api-client";
import type { PlannerItem } from "@/services/api-types";

const item = (id: string, extra: Partial<PlannerItem> = {}): PlannerItem => ({
  id, course_id: "CA", course: { id: "CA", title: { en: "Programming", ar: "برمجة" } }, kind: "assignment", exam_type: null,
  delivery: "file_submission", title: { en: `Task ${id}`, ar: `مهمة ${id}` }, opens_at: null, due_at: "2026-12-08T10:00:00Z",
  closes_at: "2026-12-08T10:00:00Z", availability: "open", late_until: null, time_limit_minutes: null, attempt_limit: null,
  assistance_mode: "guided", actionable: true, ...extra,
});

test("offline activities become calendar events and the rest become tasks", () => {
  const { tasks, events } = livePlanner([
    item("a"),
    item("q", { kind: "quiz", delivery: "online_attempt", availability: "closed" }),
    item("m", { kind: "exam", exam_type: "midterm", delivery: "offline", actionable: false }),
  ]);
  assert.deepEqual(tasks.map(t => [t.id, t.kind, t.status]), [["a", "assignment", "pending"], ["q", "quiz", "closed"]]);
  assert.deepEqual(tasks[0].course, ["Programming", "برمجة"]);
  assert.deepEqual(tasks[0].title, ["Task a", "مهمة a"]);
  assert.equal(tasks[0].href, "/student/courses/CA");
  assert.deepEqual(events.map(e => [e.id, e.kind, e.start]), [["m", ["Midterm exam", "امتحان منتصف الفصل"], "2026-12-08T10:00:00Z"]]);
});

test("a course without a title falls back to its id, and the query omits empty values", () => {
  const { tasks } = livePlanner([item("x", { course: { id: "CB", title: null } })]);
  assert.deepEqual(tasks[0].course, ["CB", "CB"]);
  assert.equal(plannerQuery({}), "");
  assert.equal(plannerQuery({ from: "2026-12-01", to: "2026-12-31", view: "attention", limit: 3 }), "?from=2026-12-01&to=2026-12-31&view=attention&limit=3");
});
