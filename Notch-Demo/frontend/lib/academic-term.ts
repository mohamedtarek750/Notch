import type { AcademicTerm, Semester } from "@/services/api-types";

/** Semester names; a term's label is always built from its semester and year as stored in the database. */
export const SEMESTER_NAMES: Record<Semester, { en: string; ar: string }> = {
  fall: { en: "Fall", ar: "خريف" },
  spring: { en: "Spring", ar: "ربيع" },
  summer: { en: "Summer", ar: "صيف" },
};
/** Calendar order inside one year, as the backend sorts terms. */
export const SEMESTERS: Semester[] = ["fall", "spring", "summer"];

export function termLabel(term: Pick<AcademicTerm, "semester" | "year">, language: "en" | "ar"): string {
  return `${SEMESTER_NAMES[term.semester][language]} ${term.year}`;
}
