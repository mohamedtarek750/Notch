import type { ConceptNodeState, EvidenceBand, NextActivityKind, SessionType, TutorStyle, WarningLevel } from "@/services/api-types";

/**
 * Paired UI strings for the live learning page (D11). `null` Arabic means no reviewed translation exists yet:
 * the English text is shown instead and the string is listed in the T-12 report. Never guess a translation here.
 */
export type Pair = readonly [en: string, ar: string | null];
export type Language = "en" | "ar";

export const pick = (pair: Pair, language: Language) => language === "ar" ? pair[1] ?? pair[0] : pair[0];

/** Evidence bands come from the backend (`evidence_band`); the frontend only names them. */
export const BAND: Record<EvidenceBand, Pair> = {
  not_assessed: ["Not yet assessed", "لم يُقيَّم بعد"],
  insufficient_evidence: ["Insufficient evidence", "أدلة غير كافية"],
  developing: ["Developing", "قيد التطور"],
  mastered: ["Mastered", "متقن"],
};

/** Confidence wording per backend band. */
export const BAND_NOTE: Record<EvidenceBand, Pair> = {
  not_assessed: ["Not enough practice evidence to estimate mastery yet.", "لا توجد أدلة تدريب كافية لتقدير الإتقان بعد."],
  insufficient_evidence: ["Not enough evidence yet", "لا توجد أدلة كافية بعد"],
  developing: ["From practice evidence. Not a grade.", "من أدلة التدريب. ليس درجة."],
  mastered: ["From practice evidence. Not a grade.", "من أدلة التدريب. ليس درجة."],
};

/** `locked` is informative only: the concept stays selectable and shows a warning. */
export const NODE_STATE: Record<ConceptNodeState, Pair> = {
  completed: ["Completed", "مكتمل"],
  available: ["Available", "متاح"],
  locked: ["Prerequisite review needed", "يحتاج مراجعة متطلب سابق"],
};

export const WARNING: Record<WarningLevel, Pair> = {
  significant: ["Important gap", "فجوة مهمة"],
  minor: ["Minor gap", null],
  low_confidence: ["Not enough evidence", "أدلة غير كافية"],
};

export const ACTIVITY: Record<NextActivityKind, Pair> = {
  practice: ["Practice", "التدريب"],
  prerequisite_check: ["Prerequisite check", null],
  remediation: ["Prerequisites to review", "متطلبات تحتاج مراجعة"],
  explanation: ["Explanation", "الشرح"],
};

export const STYLE: Record<TutorStyle, Pair> = {
  default: ["Default", "افتراضي"],
  analogy: ["Analogy", null],
  step_by_step: ["Step by step", "شرح خطوة بخطوة"],
  worked_example: ["Worked example", "مثال محلول"],
  real_world: ["Real-world example", null],
  summary: ["Summary", "ملخص"],
};
export const STYLES = Object.keys(STYLE) as TutorStyle[];

/** Arabic for backend `reason_code`s. Missing ones fall back to the backend English `reason`. */
export const REASON_AR: Record<string, string | null> = {
  prerequisites_strong: "المتطلبات السابقة جاهزة",
  minor_gap: null,
  low_confidence: null,
  significant_gap: null,
  confirmed_gap: null,
  gap_resolved: null,
  struggle_prerequisite: null,
  struggle_no_prerequisite_gap: null,
};
export const reasonText = (code: string, backendReason: string, language: Language) =>
  language === "ar" ? REASON_AR[code] ?? backendReason : backendReason;

export const TUTOR_REFUSAL: Record<string, [string, string]> = {
  out_of_scope: ["This question is outside the course material.", "هذا السؤال خارج مادة المقرر."],
  injection: ["That request cannot be answered.", "لا يمكن الإجابة عن هذا الطلب."],
  exam_protected: ["The tutor is paused during a protected exam.", "المدرّس الذكي متوقف أثناء الاختبار المحمي."],
  no_evidence: ["There is not enough approved course evidence to answer.", "لا توجد أدلة معتمدة كافية من المقرر للإجابة."],
};

/** Session type of a lecture material (the display label stays the material's own title). */
export const SESSION_TYPE: Record<SessionType, Pair> = {
  lecture: ["Lecture", "محاضرة"],
  tutorial: ["Tutorial", null],
  lab: ["Lab", null],
};

/** UI strings without a reviewed Arabic translation (shown in English, listed in the report). */
export const UI = {
  chooseConcept: ["Choose a concept from the course navigation to start.", null],
  subConcepts: ["Sub-concepts", null],
  alsoPartOf: ["Also part of", null],
  subConceptsMastered: ["Sub-concepts mastered", null],
  explanation: ["Explanation", "الشرح"],
  explanationStyle: ["Explanation style", null],
  explain: ["Explain this concept", null],
  another: ["Another explanation", null],
  startCheck: ["Start prerequisite check", null],
  continueAnyway: ["Continue anyway", null],
  checkingFor: ["Prerequisite check for", null],
  originalGoal: ["Original goal", null],
  backToGoal: ["Back to the original goal", null],
  offline: ["You are offline. Showing the last loaded data; actions resume when you reconnect.", null],
  noReadiness: ["Select a concept to see its prerequisite readiness.", null],
  prerequisiteReadiness: ["Prerequisite readiness", null],
  learnFirst: ["Before you start", null],
  reactive: ["Suggested because recent answers on this concept were missed.", null],
  depthTwo: ["indirect", null],
} as const satisfies Record<string, Pair>;
