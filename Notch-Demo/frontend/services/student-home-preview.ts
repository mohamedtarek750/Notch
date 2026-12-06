import type { AcademicTerm, Course, LearningActivity, LearningOverview, Me, Page, Path, Planner, TeachingSession } from "./api-types";
import { coursePreviewResponse, previewStructure, previewTerm } from "./student-course-preview";

/** An opt-in, development-only API-shaped preview. No fixture is included in production responses. */
export const studentHomePreviewEnabled = () =>
  process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW === "1";

const title = (en: string, ar: string) => ({ en, ar });
const course: Course = { id: "preview-functions", code: "CET351", term: previewTerm, title: title("Foundations of Computing", "أساسيات الحوسبة") };
const me: Me = {
  id: "preview-student", role: "student", name: title("Student", "الطالب"),
  courses: [{ course_id: course.id, access_role: "student", consent: "active" }],
  onboarding_completed: true, preferences: { ui_language: "en" },
};
const PREVIEW_PLAN_ID = "00000000-0000-4000-8000-000000000001";
const path: Path = {
  next: { next_objective_id: "functions", reason_code: "review_prerequisite" },
  objectives: [
    { objective: { id: "variables", title: title("Variables and data types", "المتغيرات وأنواع البيانات") }, mastery: .91, assessed: true, band: "mastered" },
    { objective: { id: "conditions", title: title("Conditional logic", "المنطق الشرطي") }, mastery: .86, assessed: true, band: "mastered" },
    { objective: { id: "functions", title: title("Functions: core concepts", "الدوال: المفاهيم الأساسية") }, mastery: .58, assessed: true, band: "developing" },
    { objective: { id: "arguments", title: title("Function arguments", "وسيطات الدوال") }, assessed: false },
  ],
};
const overview: LearningOverview = { summary: {
  mastery: { value: (0.91 + 0.86 + 0.58) / 3, assessed_concepts: 3 },
  mastered_concepts: 2,
  coverage: { assessed: 3, total: 4, ratio: 0.75 },
}, courses: [{
  course_id: course.id, title: course.title, published: true, release_id: "preview-release",
  bands: { mastered: 2, developing: 1, insufficient_evidence: 0, not_assessed: 1 }, total: 4,
  lectures: previewStructure.lectures.map(s => { const nodes = [...new Map(s.concepts.flatMap(c => [c, ...c.sub_concepts]).map(c => [c.concept_id, c])).values()]; return { key: s.key, title: s.title, session_type: s.session_type ?? null, total: nodes.length, bands: { mastered: nodes.filter(c => c.evidence_band === "mastered").length, developing: nodes.filter(c => c.evidence_band === "developing").length, insufficient_evidence: 0, not_assessed: nodes.filter(c => c.evidence_band === "not_assessed").length } }; }), focus: [{ concept_id: "functions", objective_id: "functions", label: title("Functions: core concepts", "الدوال: المفاهيم الأساسية"), evidence_band: "developing", n_evidence: 3 }], gaps: [],
}] };
const insufficientEvidenceOverview: LearningOverview = {
  summary: {
    mastery: { value: null, assessed_concepts: 0 },
    mastered_concepts: 0,
    coverage: { assessed: 0, total: 4, ratio: 0 },
  },
  courses: overview.courses.map(row => ({
    ...row,
    bands: { mastered: 0, developing: 0, insufficient_evidence: 0, not_assessed: row.total },
    focus: [],
  })),
};

function cairoDate(offset: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function activity(): LearningActivity {
  return { timezone: "Africa/Cairo", active_days: 3,
  days: [-6, -5, -4, -3, -2, -1, 0].map(offset => ({ date: cairoDate(offset), answers: offset === -6 || offset === -5 || offset === -3 || offset === -1 ? 2 : 0, hints: 0, explanations: 0, total: offset === -6 || offset === -5 || offset === -3 || offset === -1 ? 2 : 0 })),
    weeks: [], streak: { current_days: 3, qualifying_dates: [-2, -1, 0].map(cairoDate) },
  };
}

function cairoWeekStart(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 1) % 7);
  return date.toISOString().slice(0, 10);
}

function planner(): Planner {
  const due = (offset: number) => `${cairoDate(offset)}T15:00:00+02:00`;
  return { timezone: "Africa/Cairo", week_start: cairoWeekStart(cairoDate(0)), generated_at: new Date().toISOString(), from: cairoDate(0), to: cairoDate(7), items: [
    { id: "preview-quiz", course_id: course.id, course: { id: course.id, title: course.title }, kind: "quiz", exam_type: null, delivery: "online_attempt", title: title("Functions practice quiz", "اختبار تدريبي على الدوال"), opens_at: null, due_at: due(2), closes_at: due(2), availability: "open", late_until: null, time_limit_minutes: 15, attempt_limit: 1, assistance_mode: "standard", actionable: true },
    { id: "preview-assignment", course_id: course.id, course: { id: course.id, title: course.title }, kind: "assignment", exam_type: null, delivery: "offline", title: title("Review function examples", "مراجعة أمثلة الدوال"), opens_at: null, due_at: due(4), closes_at: due(4), availability: "upcoming", late_until: null, time_limit_minutes: null, attempt_limit: null, assistance_mode: "standard", actionable: false },
  ], adaptive_items: [{
    id: PREVIEW_PLAN_ID, course_id: course.id, course: { id: course.id, title: course.title },
    objective_id: "functions", title: title("Functions: core concepts", "الدوال: المفاهيم الأساسية"),
    activity: "practice", reason_code: "prerequisites_strong", status: "active",
    week_start: cairoWeekStart(cairoDate(0)),
    destination: { type: "practice", course_id: course.id, objective_id: "functions", href: `/student/courses/${course.id}/practice?objective=functions` },
  }] };
}

let teachingPreview: TeachingSession | null = null;
const TEACHING_PREVIEW_KEY = "notch:interactive-teacher-preview:v1";

function readTeachingPreview(): TeachingSession | null {
  if (teachingPreview) return teachingPreview;
  if (typeof window === "undefined") return null;
  try {
    const saved = window.sessionStorage.getItem(TEACHING_PREVIEW_KEY);
    const parsed = saved ? JSON.parse(saved) as TeachingSession : null;
    if (parsed?.course_id === course.id && parsed.release_id === "preview-release") teachingPreview = parsed;
  } catch { /* Corrupt preview storage is ignored. */ }
  return teachingPreview;
}

function saveTeachingPreview(value: TeachingSession) {
  teachingPreview = value;
  if (typeof window !== "undefined") {
    try { window.sessionStorage.setItem(TEACHING_PREVIEW_KEY, JSON.stringify(value)); } catch { /* Preview can stay in memory. */ }
  }
}

function teachingFixture(action: string, text?: string): TeachingSession {
  const now = new Date();
  const base: TeachingSession = readTeachingPreview() ?? {
    id: "00000000-0000-4000-8000-000000000002", course_id: course.id, release_id: "preview-release",
    concept_id: "functions", objective_id: "functions", plan: [], turns: [], canvas: {}, focus_index: 0,
    strategy: "default", waiting: false,
    updated_at: now.toISOString(), check_recommended: false,
  };
  const nodes = [
    { id: "step-1", kind: "key_idea" as const, text: "Development preview: a function groups reusable instructions under a name.", evidence_ids: ["preview-only"] },
    { id: "step-2", kind: "step" as const, text: "Give the function a name and an input.", evidence_ids: ["preview-only"] },
    { id: "step-3", kind: "example" as const, text: "Development preview: double(3) returns 6 when double multiplies its input by two.", evidence_ids: ["preview-only"] },
  ];
  const teacherText = action === "respond"
    ? "Development preview · scripted response, not live AI. Let's try a simpler step: what does double do to its input?"
    : action === "ask" ? "Development preview · scripted response, not live AI. The input goes into the function, then its instructions produce an output. Let's return to the objective."
      : "Development preview · scripted response, not live AI. Explore the sequence, then tell me what double(3) returns.";
  const next: TeachingSession = { ...base, updated_at: now.toISOString(), focus_index: 0,
    strategy: action === "respond" ? "step_by_step" : base.strategy,
    plan: nodes.map(node => ({ id: node.id, kind: node.kind })),
    canvas: { kind: "composable", version: 2, active: 0, primitives: [
      { id: "rule", title: "Function rule", kind: "expression", expression: "f(x) = 2x", evidence_ids: ["preview-only"] },
      { id: "mapping", title: "Inputs and outputs", kind: "table", rows: [["x", "f(x)"], [1, 2], [2, 4], [3, 6]], evidence_ids: ["preview-only"] },
      { id: "shape", title: "Graph of the rule", kind: "plot", points: [[0, 0], [1, 2], [2, 4], [3, 6]], evidence_ids: ["preview-only"] },
      { id: "input", title: "Explore an input", kind: "slider", min: 0, max: 10, step: 1, value: 3, evidence_ids: ["preview-only"] },
    ] },
    turns: [...base.turns, ...(text ? [{ role: "student" as const, kind: action, text }] : []),
      { role: "teacher" as const, kind: action, text: teacherText, citations: ["Development preview fixture · not a course source"] }],
    check_recommended: true };
  saveTeachingPreview(next);
  return next;
}

export function studentHomePreviewResponse(pathname: string, method: string, body?: unknown): Response | null {
  if (!studentHomePreviewEnabled()) return null;
  const pathOnly = pathname.split("?")[0];
  if (process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1") {
    const base = `/courses/${course.id}/learning/teaching`;
    if (pathOnly === base && method === "GET") return Response.json({ session: readTeachingPreview() });
    if (pathOnly === base && method === "POST") return Response.json({ session: teachingFixture("introduction") }, { status: 201 });
    if (pathOnly === `${base}/${readTeachingPreview()?.id}/actions` && method === "POST") {
      const input = body as { action?: string; text?: string; index?: number; component_id?: string; value?: number };
      if (input?.action === "interact" && teachingPreview?.canvas.kind === "composable" && input.component_id === "input" && typeof input.value === "number" && input.value >= 0 && input.value <= 10) {
        const next: TeachingSession = { ...teachingPreview, canvas: { ...teachingPreview.canvas,
          primitives: teachingPreview.canvas.primitives.map(part => part.kind === "slider" && part.id === "input" ? { ...part, value: input.value! } : part) },
          turns: [...teachingPreview.turns, { role: "student", kind: "interact", text: `input = ${input.value}` }], updated_at: new Date().toISOString() };
        saveTeachingPreview(next); return Response.json({ session: next });
      }
      if (input?.action === "focus" && typeof input.index === "number" && teachingPreview) {
        const next = { ...teachingPreview, focus_index: input.index, updated_at: new Date().toISOString() };
        saveTeachingPreview(next);
        return Response.json({ session: next });
      }
      if (["ask", "respond", "continue", "return"].includes(input?.action ?? ""))
        return Response.json({ session: teachingFixture(input.action!, input.text) }, { status: 202 });
    }
  }
  // Scripted display fixture for the real learning route. It never claims to be an AI result
  // and is unreachable in production. All other preview writes remain disabled.
  if (process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1" && method === "POST" && pathname.split("?")[0] === `/courses/${course.id}/tutor`) {
    return Response.json({
      answer: { locale: "en", text: "Development preview · scripted teaching content, not a live AI response.", sections: [
        { kind: "key_idea", text: "Development preview: a function groups reusable instructions under a name.", evidence_ids: ["preview-only"] },
        { kind: "step", text: "Name the function and decide what input it needs.", evidence_ids: ["preview-only"] },
        { kind: "step", text: "Run the function with an input, then observe its output.", evidence_ids: ["preview-only"] },
        { kind: "example", text: "Development preview: double(3) returns 6 when double multiplies its input by two.", evidence_ids: ["preview-only"] },
        { kind: "common_mistake", text: "Defining a function does not run it; call it to see a result.", evidence_ids: ["preview-only"] },
        { kind: "summary", text: "Development preview: input goes in, instructions run, output comes back.", evidence_ids: ["preview-only"] },
      ] },
      citations: ["Development preview fixture · not a course source"],
    });
  }
  const extended = coursePreviewResponse(pathname, method, course, overview, planner());
  if (extended) return extended;
  if (method !== "GET") return null;
  const data: Me | Page<Course> | Path | LearningOverview | LearningActivity | Planner | { term: AcademicTerm | null } | null =
    pathOnly === "/me" ? me :
    pathOnly === "/courses" ? { items: [course], next_cursor: null } :
    pathOnly === `/courses/${course.id}/path` ? path :
    pathOnly === "/me/learning/overview" ? process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE === "insufficient-evidence" || (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("previewState") === "insufficient") ? insufficientEvidenceOverview : overview :
    pathOnly === "/me/learning/activity" ? activity() :
    pathOnly === "/me/planner" ? planner() :
    pathOnly === "/academic-terms/current" ? { term: previewTerm } : null;
  return data ? Response.json(data) : Response.json({ error: { code: "preview_unavailable", message: "This service is unavailable in development preview." } }, { status: 503 });
}
