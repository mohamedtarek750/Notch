import type { SessionSummary } from "@/services/api-types";

type Translate = (en: string, ar: string) => string;
type Action = SessionSummary["recommended_actions"][number];

/** The summary's counts, each from persisted evidence; `of` is every concept the session teaches. */
export function summaryRows(summary: SessionSummary, t: Translate) {
  return [
    { key: "covered", label: t("Covered", "تمت دراستها"), hint: t("You opened an explanation, asked for a hint or answered.", "فتحت شرحًا أو طلبت تلميحًا أو أجبت."), count: summary.covered.length },
    { key: "assessed", label: t("Assessed", "تم تقييمها"), hint: t("Independent answers exist.", "توجد إجابات مستقلة."), count: summary.assessed.length },
    { key: "mastered", label: t("Mastered", "متقنة"), hint: t("Enough independent evidence shows mastery.", "تُظهر أدلة مستقلة كافية الإتقان."), count: summary.mastered.length },
    { key: "not_assessed", label: t("Not assessed", "لم تُقيَّم"), hint: t("No independent answers yet. Not counted as weak.", "لا توجد إجابات مستقلة بعد، ولا تُعدّ ضعفًا."), count: summary.not_assessed.length },
  ].map(row => ({ ...row, of: summary.total }));
}

/** In-page actions stay in the learning workspace; practice opens the course practice page. */
export function actionTarget(action: Action): { inPage: true; phase: "explanation" | "understanding-check"; conceptId: string } | { inPage: false; href: string } {
  if (action.kind === "continue_check") return { inPage: true, phase: "explanation", conceptId: action.concept.concept_id };
  if (action.kind === "check_understanding") return { inPage: true, phase: "understanding-check", conceptId: action.concept.concept_id };
  return { inPage: false, href: action.href };
}

export function actionLabel(action: Action, t: Translate, text: (value: { en: string; ar: string }) => string) {
  const concept = text(action.concept.label);
  switch (action.kind) {
    case "continue_check": return t(`Continue the prerequisite check for ${concept}`, `تابع فحص المتطلب السابق لـ ${concept}`);
    case "review_prerequisite": return t(`Review the prerequisite ${concept}`, `راجع المتطلب السابق ${concept}`);
    case "practice": return t(`Practise ${concept}`, `تدرّب على ${concept}`);
    case "check_understanding": return t(`Check your understanding of ${concept}`, `اختبر فهمك لـ ${concept}`);
  }
}
