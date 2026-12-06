import type { LearningOverview, PrerequisiteGap } from "@/services/api-types";

type Translate = (en: string, ar: string) => string;

/** Prerequisite-gap statuses, each with its own label: amber states never look like one another or like red. */
export const GAP_STATUS: Record<PrerequisiteGap["status"], { label: readonly [string, string]; explain: readonly [string, string]; action: readonly [string, string]; tone: "amber" | "rose" }> = {
  suspected: { label: ["Suspected prerequisite gap", "فجوة محتملة في متطلب سابق"], explain: ["A check is collecting evidence. Nothing is confirmed yet.", "يجمع فحصٌ الأدلة. لم يُؤكَّد شيء بعد."], action: ["Continue the check", "تابع الفحص"], tone: "amber" },
  pending_reassessment: { label: ["Confirmed gap · re-check pending", "فجوة مؤكدة · إعادة الفحص معلّقة"], explain: ["The check confirmed this gap. Review it, then take the re-check.", "أكّد الفحص هذه الفجوة. راجعها ثم أعد الفحص."], action: ["Continue the review", "تابع المراجعة"], tone: "amber" },
  confirmed: { label: ["Confirmed gap", "فجوة مؤكدة"], explain: ["The check confirmed this gap and you left before a re-check cleared it.", "أكّد الفحص هذه الفجوة وغادرت قبل أن تزيلها إعادة الفحص."], action: ["Review again", "راجع مجددًا"], tone: "rose" },
};

export type GapRow = { key: string; courseTitle: { en: string; ar: string }; kind: "weakness" | PrerequisiteGap["status"]; concept: { en: string; ar: string }; prerequisite?: { en: string; ar: string }; href: string };

/** Current concept weaknesses (developing evidence) and prerequisite gaps from checks. Unassessed concepts never appear. */
export function gapRows(overview: LearningOverview): GapRow[] {
  return overview.courses.filter(course => course.published).flatMap(course => [
    ...(course.gaps ?? []).map(gap => ({ key: `gap:${gap.episode_id}`, courseTitle: course.title, kind: gap.status, concept: gap.target.label, prerequisite: gap.prerequisite.label, href: gap.href })),
    ...course.focus.filter(item => item.evidence_band === "developing").map(item => ({
      key: `weak:${course.course_id}:${item.objective_id}`, courseTitle: course.title, kind: "weakness" as const, concept: item.label,
      href: `/student/courses/${encodeURIComponent(course.course_id)}/practice?objective=${encodeURIComponent(item.objective_id)}`,
    })),
  ]);
}

export function gapText(row: GapRow, t: Translate) {
  if (row.kind === "weakness") return { label: t("Developing", "قيد التطور"), explain: t("Independent answers show this concept needs targeted practice.", "تشير الإجابات المستقلة إلى حاجة هذا المفهوم لتدريب موجّه."), action: t("Practise this concept", "تدرّب على هذا المفهوم"), tone: "amber" as const };
  const status = GAP_STATUS[row.kind];
  return { label: t(...status.label), explain: t(...status.explain), action: t(...status.action), tone: status.tone };
}
