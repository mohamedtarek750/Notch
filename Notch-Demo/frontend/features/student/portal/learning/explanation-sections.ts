import type { ExplanationSection, ExplanationSectionKind, TutorAnswer } from "@/services/api-types";

type Pair = readonly [en: string, ar: string];

/** Developer-owned renderers: one heading per known kind. Unknown kinds are never rendered. */
export const SECTION_TITLES: Record<ExplanationSectionKind, Pair> = {
  key_idea: ["Key idea", "الفكرة الأساسية"],
  step: ["Steps", "الخطوات"],
  example: ["Example", "مثال"],
  common_mistake: ["Common mistake", "خطأ شائع"],
  summary: ["Summary", "الخلاصة"],
};

export type SectionGroup = { kind: ExplanationSectionKind; items: ExplanationSection[] };

/**
 * The renderable sections of an answer: known kinds with text and at least one citation, in the
 * order given, with consecutive steps grouped into one numbered list. Anything else is dropped;
 * an empty result means "show the plain cited answer".
 */
export function sectionGroups(answer: TutorAnswer | null | undefined): SectionGroup[] {
  const groups: SectionGroup[] = [];
  for (const section of answer?.answer?.sections ?? []) {
    if (!section || !Object.hasOwn(SECTION_TITLES, section.kind)) continue;
    if (typeof section.text !== "string" || !section.text.trim()) continue;
    if (!Array.isArray(section.evidence_ids) || !section.evidence_ids.length) continue;
    const last = groups.at(-1);
    if (section.kind === "step" && last?.kind === "step") last.items.push(section);
    else groups.push({ kind: section.kind, items: [section] });
  }
  return groups;
}
