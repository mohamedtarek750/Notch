// Live mode: maps GET /me/planner onto the planner's types. Pure, so it can be unit tested.
// Offline activities (in class or on paper) are calendar events; the rest are tasks.
import type { Copy } from "@/features/student/portal/data";
import type { Bilingual, PlannerItem } from "@/services/api-types";
import type { PlannerEvent, PlannerTask } from "./planner-model";

const copy = (value: Bilingual | null, fallback: string): Copy => value ? [value.en, value.ar] : [fallback, fallback];
const KIND: Record<PlannerItem["kind"], Copy> = {
  assignment: ["Assignment", "واجب"],
  quiz: ["Quiz", "اختبار قصير"],
  exam: ["Exam", "امتحان"],
  practical: ["Practical", "عملي"],
};
const EXAM: Record<NonNullable<PlannerItem["exam_type"]>, Copy> = {
  midterm: ["Midterm exam", "امتحان منتصف الفصل"],
  final: ["Final exam", "الامتحان النهائي"],
  other: ["Exam", "امتحان"],
};
const IN_CLASS: Copy = ["In class", "داخل القاعة"];

export function livePlanner(items: readonly PlannerItem[]): { tasks: PlannerTask[]; events: PlannerEvent[] } {
  const tasks: PlannerTask[] = [];
  const events: PlannerEvent[] = [];
  for (const item of items) {
    const course = copy(item.course.title, item.course.id);
    const href = `/student/courses/${encodeURIComponent(item.course.id)}`;
    if (item.delivery === "offline") {
      events.push({
        id: item.id, courseId: item.course.id, course, title: [item.title.en, item.title.ar],
        kind: item.exam_type ? EXAM[item.exam_type] : KIND[item.kind], start: item.due_at, location: IN_CLASS, href,
      });
    } else {
      tasks.push({
        id: item.id, courseId: item.course.id, course, title: [item.title.en, item.title.ar], kind: item.kind,
        due: item.due_at, status: item.availability === "closed" ? "closed" : "pending", href,
      });
    }
  }
  return { tasks, events };
}
