/**
 * Phase 4: structured explanation sections for `tutor_answer`. The model may only fill a fixed,
 * developer-owned set of text section kinds; every section must cite authorized evidence. Anything
 * else drops the sections and the plain cited answer is used. Presentation only; never mastery.
 */

export const SECTION_KINDS = ["key_idea", "step", "example", "common_mistake", "summary"] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];
export type Section = { kind: SectionKind; text: string; evidenceIds: string[] };

export const MAX_SECTIONS = 8;
export const MAX_SECTION_TEXT = 1200;

/** The learner's chosen level of detail, as a model instruction. Not an academic threshold. */
const DETAIL = {
  brief: "brief: only the essential idea in a few sentences",
  standard: "standard",
  detailed: "detailed: cover each part of the idea fully",
} as const;

export function detailInstruction(detail: string | undefined): string {
  return DETAIL[detail as keyof typeof DETAIL] ?? DETAIL.standard;
}

const SECTIONS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      kind: { type: "string", enum: [...SECTION_KINDS] },
      text: { type: "string" },
      evidenceIds: { type: "array", items: { type: "string" } },
    },
    required: ["kind", "text", "evidenceIds"],
  },
};

type ObjectSchema = { type: string; properties: Record<string, unknown>; required: string[] };

/** The answer schema with a required `sections` array, for structured explanations only. */
export function structuredSchema(base: ObjectSchema): ObjectSchema {
  return { ...base, properties: { ...base.properties, sections: SECTIONS_SCHEMA }, required: [...base.required, "sections"] };
}

/**
 * The validated sections, or null when any section is malformed, uncited or cites evidence that
 * was not given to the model. Null means "fall back to the plain answer", never "invent one".
 */
export function validateSections(value: unknown, authorized: ReadonlySet<string>): Section[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_SECTIONS) return null;
  const sections: Section[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const { kind, text, evidenceIds } = item as Record<string, unknown>;
    if (typeof kind !== "string" || !(SECTION_KINDS as readonly string[]).includes(kind)) return null;
    if (typeof text !== "string") return null;
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_SECTION_TEXT) return null;
    if (!Array.isArray(evidenceIds) || !evidenceIds.length) return null;
    if (!evidenceIds.every((id) => typeof id === "string" && authorized.has(id))) return null;
    sections.push({ kind: kind as SectionKind, text: trimmed, evidenceIds: [...new Set(evidenceIds as string[])] });
  }
  return sections;
}
