import type { Bilingual, DiagnosisStage, ResumeDestination } from "@/services/api-types";

type Translate = (en: string, ar: string) => string;
type Text = (value: Bilingual) => string;

const STAGE: Record<DiagnosisStage, readonly [string, string]> = {
  diagnosing: ["a prerequisite check", "فحص متطلب سابق"],
  remediating: ["prerequisite review", "مراجعة متطلب سابق"],
  reassessing: ["a re-check of a prerequisite", "إعادة فحص متطلب سابق"],
  closed: ["a finished check", "فحص منتهٍ"],
};

const UNAVAILABLE: Record<Extract<ResumeDestination, { status: "unavailable" }>["reason"], readonly [string, string]> = {
  not_published: ["Your last activity is unavailable: this course has no published learning content right now.", "نشاطك الأخير غير متاح: لا يوجد محتوى تعلّم منشور لهذا المقرر الآن."],
  session_unavailable: ["Your last activity is unavailable: that session is no longer published.", "نشاطك الأخير غير متاح: لم تعد تلك الجلسة منشورة."],
  concept_unavailable: ["Your last activity is unavailable: that concept is no longer in the session.", "نشاطك الأخير غير متاح: لم يعد ذلك المفهوم ضمن الجلسة."],
};

export type ResumeView = { available: boolean; href: string; action: string; headline: string; detail: string | null };

/** How a saved place is offered. An unavailable place is explained and offers a safe fallback, never another goal. */
export function resumeView(resume: ResumeDestination, t: Translate, text: Text): ResumeView {
  if (resume.status === "unavailable") {
    return { available: false, href: resume.fallback_href, action: resume.reason === "concept_unavailable" ? t("Open the session", "فتح الجلسة") : t("Open the course", "فتح المقرر"), headline: t(...UNAVAILABLE[resume.reason]), detail: null };
  }
  const concept = text(resume.concept.label);
  const step = resume.step === "understanding_check" ? t("understanding check", "فحص الفهم") : t("explanation", "الشرح");
  const notes = [
    resume.intervention ? t(`You were in ${STAGE[resume.intervention.stage][0]}${resume.intervention.prerequisite ? ` on ${text(resume.intervention.prerequisite)}` : ""}.`, `كنت في ${STAGE[resume.intervention.stage][1]}${resume.intervention.prerequisite ? ` عن ${text(resume.intervention.prerequisite)}` : ""}.`) : null,
    resume.release_changed ? t("The course content was updated since then.", "تم تحديث محتوى المقرر منذ ذلك الحين.") : null,
  ].filter((note): note is string => !!note);
  return { available: true, href: resume.href, action: t("Resume learning", "استئناف التعلّم"), headline: t(`${concept} · ${step} · ${resume.lecture_title}`, `${concept} · ${step} · ${resume.lecture_title}`), detail: notes.join(" ") || null };
}

/** The most recently saved place across courses. */
export function latestResume<T extends { resume: ResumeDestination | null }>(items: T[]): T | null {
  return items.filter(item => item.resume).sort((a, b) => Date.parse(b.resume!.updated_at) - Date.parse(a.resume!.updated_at))[0] ?? null;
}
