"use client";

import { useLiveSession } from "@/features/student/live/workspace";
import type { Bilingual } from "@/services/api-types";
import { useStudent } from "../context";
import { pick, type Language, type Pair } from "./strings";

export { ApiFeedback } from "@/features/student/live/workspace";

/**
 * The learning page inside the Notch student portal: the account comes from the live session, the language
 * from the portal's own language switch (persisted by the portal store), so switching keeps all page state.
 */
export function useLearningSession() {
  const { me } = useLiveSession();
  const { language: portalLanguage } = useStudent();
  const language: Language = portalLanguage === "ar" ? "ar" : "en";
  const t = (en: string, ar: string) => (language === "ar" ? ar : en);
  const tp = (pair: Pair) => pick(pair, language);
  const text = (value: Bilingual) => value[language];
  return { me, language, t, tp, text };
}
