"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, RefreshCw, Sparkles } from "lucide-react";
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
  const [followUp, setFollowUp] = useState("");
  const [activeSection, setActiveSection] = useState(0);
  const [expanded, setExpanded] = useState(false);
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
    setBusy(false); setAnswer(null); setError(""); setActiveSection(0); setExpanded(false);
  }, [settings]);

  async function explain(followUpPrompt?: string) {
    const prompt = followUpPrompt ?? (contextual ? question.trim() : text(concept.label));
    if (busy || disabled || !prompt) return;
    setBusy(true); setError("");
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      const started = await api.tutor(courseId, { purpose: "official", question: prompt, locale, style, objective_id: concept.objective_id, structured: true, detail });
      if (controller.signal.aborted) return;
      if ("answer" in started) { setAnswer(started.answer); setActiveSection(0); return; }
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
      setActiveSection(0);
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
  const hasSections = groups.length > 0;
  const visibleGroups = expanded ? groups : groups.slice(activeSection, activeSection + 1);
  return <Card as="section" aria-labelledby={headingId} className="overflow-hidden border-violet-500/30 bg-gradient-to-b from-violet-500/[.08] to-transparent p-0">
    <div className="border-b border-violet-500/20 px-5 py-5 sm:px-7">
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-violet-400"><Sparkles size={16} aria-hidden="true" />{t("Collaborative learning canvas", "مساحة التعلم التفاعلي")}</p>
      <h2 id={headingId} className="text-2xl font-semibold">{contextual ? t("Tutor", "المدرّس الذكي") : t("Learn with NOTCH Teacher", "تعلّم مع مدرّس نوتش")}</h2>
      {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1" && <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">Development preview · scripted teaching content, not live AI</p>}
      <p className="mt-2 text-sm text-muted-foreground">{t("Explore an explanation grounded in your course, then ask the teacher to go deeper. Your formal understanding check remains a separate step.", "استكشف شرحاً يستند إلى المقرر، ثم اسأل المدرّس للتعمق. يظل اختبار الفهم الرسمي خطوة مستقلة.")}</p>
    </div>
    <div className="space-y-5 p-5 sm:p-7">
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
      <Button onClick={() => void explain()} disabled={busy || disabled || (contextual && !question.trim())} variant={answer ? "outline" : "default"}>
        {answer ? <RefreshCw aria-hidden="true" /> : <Sparkles aria-hidden="true" />}{contextual ? t("Send question", "أرسل السؤال") : answer ? tp(UI.another) : tp(UI.explain)}
      </Button>
    </div>
    {busy && <p role="status" className="text-base text-muted-foreground">{t("The tutor is thinking…", "المدرّس يفكر…")}</p>}
    {error && <p role="alert" className="text-danger-ink">{error}</p>}
    {answer?.refused && <p role="status">{t(...(TUTOR_REFUSAL[answer.refused.reason] ?? TUTOR_REFUSAL.out_of_scope))}</p>}
    {hasSections && <div className="rounded-2xl border border-violet-500/25 bg-background/75 p-4 sm:p-6" data-testid="teaching-canvas">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-violet-400"><BookOpen size={18} aria-hidden="true" />{t("Teaching canvas", "مساحة الشرح")}</div>
        <button type="button" className="text-sm text-violet-400 underline-offset-4 hover:underline" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
          {expanded ? t("Focus on one idea", "ركز على فكرة واحدة") : t("Explore full explanation", "استكشف الشرح الكامل")}
        </button>
      </div>
      {!expanded && <div className="mb-4 flex flex-wrap gap-2" aria-label={t("Explanation sections", "أقسام الشرح")}>
        {groups.map((group, index) => <button key={`${group.kind}:${index}`} type="button" onClick={() => setActiveSection(index)} aria-current={activeSection === index ? "step" : undefined}
          className={`rounded-full border px-3 py-1 text-xs ${activeSection === index ? "border-violet-400 bg-violet-500/20 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>
          {t(...SECTION_TITLES[group.kind])}
        </button>)}
      </div>}
      <ExplanationSections groups={visibleGroups} locale={answer?.answer?.locale === "ar" ? "ar" : "en"} t={t} />
      {!expanded && groups.length > 1 && <div className="mt-6 flex items-center justify-between gap-3 border-t pt-4 text-sm">
        <Button variant="outline" size="sm" disabled={activeSection === 0} onClick={() => setActiveSection(index => index - 1)}><ArrowLeft aria-hidden="true" />{t("Previous", "السابق")}</Button>
        <span className="text-muted-foreground">{activeSection + 1} / {groups.length}</span>
        <Button variant="outline" size="sm" disabled={activeSection === groups.length - 1} onClick={() => setActiveSection(index => index + 1)}>{t("Next idea", "الفكرة التالية")}<ArrowRight aria-hidden="true" /></Button>
      </div>}
    </div>}
    {hasSections ? null
      : answer?.answer?.text && <p className="whitespace-pre-line" dir={answer.answer.locale === "ar" ? "rtl" : "ltr"}>{answer.answer.text}</p>}
    {!contextual && answer && !answer.refused && <div className="space-y-3 border-t pt-5">
      <h3 className="text-base font-semibold">{t("Explore with the teacher", "استكشف مع المدرّس")}</h3>
      <div className="flex flex-wrap gap-2">{[
        [t("Another example", "مثال آخر"), t(`Give another course-grounded example of ${text(concept.label)}.`, `أعط مثالاً آخر من المقرر عن ${text(concept.label)}.`)],
        [t("Simplify this", "بسّط هذا"), t(`Explain ${text(concept.label)} more simply.`, `اشرح ${text(concept.label)} بطريقة أبسط.`)],
        [t("Why does it matter?", "لماذا هذا مهم؟"), t(`Why does ${text(concept.label)} matter in this course?`, `لماذا ${text(concept.label)} مهم في هذا المقرر؟`)],
      ].map(([label, prompt]) => <Button key={label} variant="outline" size="sm" disabled={busy || disabled} onClick={() => void explain(prompt)}>{label}</Button>)}</div>
      <form onSubmit={event => { event.preventDefault(); const prompt = followUp.trim(); if (prompt) { setFollowUp(""); void explain(prompt); } }} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor={`${id}-follow-up`}>{t("Ask a course question", "اسأل سؤالاً عن المقرر")}</label>
        <input id={`${id}-follow-up`} value={followUp} onChange={event => setFollowUp(event.target.value)} maxLength={2000} disabled={busy || disabled}
          placeholder={t("Ask a question about this concept…", "اسأل عن هذا المفهوم…")} className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-base" />
        <Button type="submit" disabled={busy || disabled || !followUp.trim()}>{t("Ask teacher", "اسأل المدرّس")}</Button>
      </form>
    </div>}
    {!!answer?.citations?.length && <p className="text-base text-muted-foreground">{t("Sources", "المصادر")}: {answer.citations.join(", ")}</p>}
    </div>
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
