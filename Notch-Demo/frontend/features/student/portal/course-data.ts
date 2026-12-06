import type { AcademicTerm, Bilingual, LearningOverview, PlannerItem, LearningStructure, ResumeDestination } from "@/services/api-types";

export type StudentCourseCard = {
  id: string; code: string; title: Bilingual; term: AcademicTerm;
  instructors: Bilingual[]; published_sessions: number;
  summary: LearningOverview["summary"];
  recent_session: { key: string; title: string; at: string } | null;
  /** Phase 6: the saved learning place, validated by the server; never inferred from recent practice. */
  resume: ResumeDestination | null;
};
export type StudentCourseList = { term: AcademicTerm | null; items: StudentCourseCard[] };
export type StudentAssessment = Omit<PlannerItem, "course" | "actionable" | "due_at" | "closes_at"> & {
  due_at: string | null; closes_at: string | null;
  instructions?: Bilingual;
};
export type CourseSort = "name" | "recent" | "progress";
export function sortCourses(items: StudentCourseCard[], sort: CourseSort) {
  const progress = (c: StudentCourseCard) => c.summary.coverage.total ? c.summary.mastered_concepts / c.summary.coverage.total : -1;
  return [...items].sort((a, b) => {
    const difference = sort === "recent" ? (Date.parse(b.recent_session?.at ?? "") || 0) - (Date.parse(a.recent_session?.at ?? "") || 0)
      : sort === "progress" ? progress(b) - progress(a) : 0;
    return difference || a.title.en.localeCompare(b.title.en, "en") || a.id.localeCompare(b.id, "en");
  });
}
export function sessionNodes(session: LearningStructure["lectures"][number]) {
  return [...new Map(session.concepts.flatMap(c => [c, ...c.sub_concepts]).map(c => [c.concept_id, c])).values()];
}
export function sessionEntry(session: LearningStructure["lectures"][number], objective?: string) {
  const nodes = sessionNodes(session);
  return nodes.find(n => n.objective_id === objective)?.concept_id ?? session.concepts[0]?.concept_id;
}
