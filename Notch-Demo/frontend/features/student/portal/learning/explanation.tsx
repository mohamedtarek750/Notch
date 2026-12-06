"use client";

import { useEffect, useId, useRef, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, ApiError } from "@/services/api-client";
import { pollJob } from "@/services/job-poll";
import { nextClientSequence } from "@/services/practice-session";
import type { ConceptState, Me, TutorAnswer, TutorDetail, TutorStyle } from "@/services/api-types";
import { SECTION_TITLES, sectionGroups, type SectionGroup } from "./explanation-sections";
import { TUTOR_REFUSAL, UI } from "./strings";
import { StylePicker, tutorBudget, tutorConsent, tutorFailure } from "./tutor-shared";
import { useLearningSession as useLiveSession } from "./session";

export const preferredStyle: Record<NonNullable<NonNullable<Me["preferences"]>["presentation"]>, TutorStyle> = {
  short: "summary",
  steps: "step_by_step",
  example: "worked_example",
  detailed: "default",
};

/**
 * Cited tutor explanation for one objective. Each completed, non-refused explanation is reported once
 * (POST learning/explanations); later ones for the same objective are marked `regenerated`.
 * Answers live in component memory only (D13).
 */
export function ConceptExplanation({ courseId, concept, disabled, contextual = false, style: chosenStyle, detail = "standard", explanationLanguage }: {
  courseId: string; concept: ConceptState; disabled?: boolean; contextual?: boolean;
  /** Set by the page (its Personalize menu): the style picker is then not shown here. */
  style?: TutorStyle;
  /** Phase 4 Personalize overrides: level of detail and explanation language (default: the interface language). */
  detail?: TutorDetail; explanationLanguage?: "ar" | "en";
}) {
  const { me, t, tp, text, language } = useLiveSession();
  const id = useId();
  const headingId = contextual ? `${id}-title` : "explanation-title";
  const [question, setQuestion] = useState("");
  const [styleOverride, setStyle] = useState<TutorStyle>();
  const presentation = me.preferences?.presentation;
  const style = chosenStyle ?? styleOverride ?? (presentation ? preferredStyle[presentation] : "default");
  const [answer, setAnswer] = useState<TutorAnswer | null>(null);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const locale = explanationLanguage ?? language;
  // Stale-response safety: a new style, detail or language cancels the request in flight and clears
  // the answer, so an explanation is never shown under settings it was not generated for.
  const settings = `${style}|${detail}|${locale}`;
  const lastSettings = useRef(settings);
  useEffect(() => {
    if (lastSettings.current === settings) return;
    lastSettings.current = settings;
    abort.current?.abort();
    setBusy(false); setAnswer(null); setError("");
  }, [settings]);

  async function explain() {
    const prompt = contextual ? question.trim() : text(concept.label);
    if (busy || disabled || !prompt) return;
    setBusy(true); setError("");
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      const started = await api.tutor(courseId, { purpose: "official", question: prompt, locale, style, objective_id: concept.objective_id, ...(contextual ? {} : { structured: true, detail }) });
      if (controller.signal.aborted) return;
      if ("answer" in started) { setAnswer(started.answer); return; }
      const job = await pollJob(api.job, started.job, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (job.status !== "completed" || !job.result) {
        if (job.error_code === "consent_required") setAnswer(null);
        setError(job.error_code === "consent_required" ? tutorConsent(t)
          : job.error_code === "budget_exceeded" ? tutorBudget(t)
          : job.status === "failed" || job.status === "cancelled" ? t("The tutor could not answer. Please retry.", "تعذر على المدرّس الإجابة. حاول مجدداً.")
            : t("The tutor is taking longer than usual. Ask again in a moment.", "المدرّس يستغرق وقتاً أطول من المعتاد. اسأل مجدداً بعد قليل."));
        return;
      }
      const result = job.result as TutorAnswer;
      setAnswer(result);
      if (!result.refused && !contextual) {
        const regenerated = shown > 0;
        setShown(n => n + 1);
        // Event only: a failure here must not hide the explanation from the learner.
        await api.explanationShown(courseId, { job_id: job.id, objective_id: concept.objective_id, style, regenerated, client_sequence: nextClientSequence() }).catch(() => undefined);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && (e.code === "consent_required" || [401, 403, 404, 423].includes(e.status))) setAnswer(null);
      setError(tutorFailure(e, t));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const groups = sectionGroups(answer);
  return <Card as="section" aria-labelledby={headingId} className="space-y-4 p-4 sm:p-5">
    <h2 id={headingId} className="text-xl font-semibold">{contextual ? t("Tutor", "المدرّس الذكي") : tp(UI.explanation)}</h2>
    {contextual && <div className="space-y-2">
      <label htmlFor={`${id}-question`} className="text-sm font-medium">
        {t("Ask about this objective", "اسأل عن هذا الهدف")}: {text(concept.label)}
      </label>
      <textarea id={`${id}-question`} rows={3} maxLength={2000} value={question}
        className="w-full rounded-xl border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-ring"
        onChange={event => setQuestion(event.target.value)} disabled={busy || disabled} />
    </div>}
    <div className="flex flex-wrap items-end gap-3">
      {!chosenStyle && <StylePicker id={`${id}-style`} value={style} onChange={setStyle} tp={tp} disabled={busy} />}
      <Button onClick={explain} disabled={busy || disabled || (contextual && !question.trim())} variant={answer ? "outline" : "default"}>
        {answer ? <RefreshCw aria-hidden="true" /> : <Sparkles aria-hidden="true" />}{contextual ? t("Send question", "أرسل السؤال") : answer ? tp(UI.another) : tp(UI.explain)}
      </Button>
    </div>
    {busy && <p role="status" className="text-base text-muted-foreground">{t("The tutor is thinking…", "المدرّس يفكر…")}</p>}
    {error && <p role="alert" className="text-danger-ink">{error}</p>}
    {answer?.refused && <p role="status">{t(...(TUTOR_REFUSAL[answer.refused.reason] ?? TUTOR_REFUSAL.out_of_scope))}</p>}
    {groups.length ? <ExplanationSections groups={groups} locale={answer?.answer?.locale === "ar" ? "ar" : "en"} t={t} />
      : answer?.answer?.text && <p className="whitespace-pre-line" dir={answer.answer.locale === "ar" ? "rtl" : "ltr"}>{answer.answer.text}</p>}
    {!!answer?.citations?.length && <p className="text-base text-muted-foreground">{t("Sources", "المصادر")}: {answer.citations.join(", ")}</p>}
  </Card>;
}

/** Text-only rendering: React escapes every string; no HTML, script or markup from the model runs. */
export function ExplanationSections({ groups, locale, t }: { groups: SectionGroup[]; locale: "ar" | "en"; t: (en: string, ar: string) => string }) {
  return <div className="space-y-3" data-testid="explanation-sections" dir={locale === "ar" ? "rtl" : "ltr"}>
    {groups.map((group, index) => <section key={`${group.kind}:${index}`} data-kind={group.kind} className="space-y-1">
      <h3 className="text-base font-semibold">{t(...SECTION_TITLES[group.kind])}</h3>
      {group.kind === "step"
        ? <ol className="list-decimal space-y-1 ps-5">{group.items.map((item, i) => <li key={i} className="whitespace-pre-line">{item.text}</li>)}</ol>
        : <p className="whitespace-pre-line">{group.items[0].text}</p>}
    </section>)}
  </div>;
}
