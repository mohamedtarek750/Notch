import type { AcademicTerm, Course, LearningOverview, LearningReadiness, LearningStructure, NextActivity, Planner, StructureNode } from "./api-types";
import type { StudentCourseList } from "@/features/student/portal/course-data";
const label = (en: string, ar: string) => ({ en, ar });
export const previewTerm: AcademicTerm = { id: "preview-term", code: "fall-2026", semester: "fall", year: 2026, name: label("Fall 2026 · Preview", "خريف ٢٠٢٦ · معاينة"), is_current: true };
const node = (id: string, en: string, band: StructureNode["evidence_band"]): StructureNode => ({ concept_id: id, objective_id: id, label: label(en, en), p_mastery: band === "mastered" ? .9 : .58, n_evidence: band === "not_assessed" ? 0 : 3, evidence_band: band, state: band === "mastered" ? "completed" : "available", scope: "course", prerequisite_ids: [], sub_concepts: [] });
export const previewStructure: LearningStructure = { release_id: "preview-release", recent_practice_objective_id: "functions", lectures: [
  { key: "lecture-functions", title: "Functions: core concepts", session_type: "lecture", academic_order: 1, concepts: [node("variables", "Variables and data types", "mastered"), { ...node("functions", "Functions: core concepts", "developing"), sub_concepts: [{ ...node("arguments", "Function arguments", "not_assessed"), parent_id: "functions", depth: 1 }] }] },
  { key: "lab-functions", title: "Applying functions", session_type: "lab", academic_order: 2, concepts: [node("conditions", "Conditional logic", "mastered"), node("functions", "Functions: core concepts", "developing")] },
], unassigned: [] };
export function coursePreviewResponse(pathname: string, method: string, course: Course, overview: LearningOverview, planner: Planner): Response | null {
  const url = new URL(pathname, "http://preview.local"); const path = url.pathname;
  if (method !== "GET") return Response.json({ error: { code: "preview_read_only", message: "Development preview: live writes and AI requests are disabled." } }, { status: 409 });
  const state = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("previewState");
  if (state === "error" && path !== "/me") return Response.json({ error: { code: "preview_error", message: "Preview error state" } }, { status: 503 });
  if (path === "/me/courses") {
    const unconfirmedTerm = state === "unconfirmed-term";
    const result: StudentCourseList = { term: unconfirmedTerm ? null : previewTerm, items: state === "empty" || unconfirmedTerm ? [] : [{ ...course, code: "CET351", term: previewTerm, instructors: [label("Preview Instructor", "مدرس المعاينة")], published_sessions: 2, summary: overview.summary, recent_session: { key: "lecture-functions", title: "Functions: core concepts", at: "2026-12-05T12:00:00Z" }, resume: null }] };
    return Response.json(result);
  }
  if (path === `/courses/${course.id}/learning/structure`) return Response.json(previewStructure);
  if (path === `/courses/${course.id}/learning/next`) {
    if (state === "insufficient" || process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE === "insufficient-evidence") {
      return Response.json({ error: { code: "no_learning_recommendation", message: "No recommendation is available without assessed evidence." } }, { status: 404 });
    }
    const concepts = previewStructure.lectures.flatMap(session => session.concepts.flatMap(node => [node, ...node.sub_concepts]));
    const objective = url.searchParams.get("objective_id");
    const target = objective ? concepts.find(concept => concept.objective_id === objective) : concepts.find(concept => concept.concept_id === "functions");
    if (!target) return Response.json({ error: { code: "concept_not_found", message: "The requested preview concept does not exist." } }, { status: 404 });
    const result: NextActivity = {
      objective_id: target.objective_id,
      concept_id: target.concept_id,
      label: target.label,
      activity: "practice",
      reason_code: "prerequisites_strong",
      reason: "Continue with the existing learning policy.",
      needs_prerequisite_check: false,
      remediation_required: false,
      can_proceed: true,
      original_target: target,
      reactive: false,
    };
    return Response.json(result);
  }
  if (path === "/me/learning/history") return Response.json({ timezone: "Africa/Cairo", scope: "current_published_release", courses: overview.courses, weeks: [], insufficient_history: true });
  if (path === `/courses/${course.id}/learning/readiness`) {
    const all = previewStructure.lectures.flatMap(l => l.concepts.flatMap(c => [c, ...c.sub_concepts]));
    const target = all.find(c => c.objective_id === url.searchParams.get("objective_id")) ?? all[0];
    const result: LearningReadiness = { target, prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null, reason_code: "prerequisites_strong", reason: "Preview navigation fixture", can_proceed: true };
    return Response.json(result);
  }
  if (path === `/courses/${course.id}/activities`) return Response.json({ items: planner.items, next_cursor: null });
  const activity = planner.items.find(a => path === `/courses/${course.id}/activities/${a.id}`);
  if (activity) return Response.json({ ...activity, instructions: label("Preview published instructions. Submission execution is unavailable.", "تعليمات منشورة للمعاينة. تنفيذ التسليم غير متاح.") });
  return null;
}
