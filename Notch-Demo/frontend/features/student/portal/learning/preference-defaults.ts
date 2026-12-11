import type { OnboardingDraft, TutorDetail } from "@/services/api-types";

/** Lesson defaults from the saved onboarding answers. Personalize overrides them for the lesson only. */
export function explanationDefaults(draft: OnboardingDraft | null | undefined): { detail: TutorDetail; language: "ar" | "en" | "" } {
  const detail: TutorDetail = draft?.explanation_detail === "short" ? "brief" : draft?.explanation_detail === "detailed" ? "detailed" : "standard";
  // Egyptian Arabic starts from Arabic here; the dialect is not yet sent to the tutor.
  const language = draft?.learning_language === "english" ? "en" : draft?.learning_language === "arabic_technical" || draft?.learning_language === "egyptian_arabic" ? "ar" : "";
  return { detail, language };
}
