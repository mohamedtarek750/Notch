"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { ComposableTeachingCanvas, ConceptState, TeachingCanvas, TeachingNextAction, TeachingSession, TeachingStrategy, TutorDetail, TutorStyle } from "@/services/api-types";
import { updateTeachingCanvas } from "@/services/teaching-canvas";
import { SECTION_TITLES } from "./explanation-sections";
import { TeachingPrimitives } from "./teaching-primitives";
import { useLearningSession } from "./session";

const STRATEGY_LABELS: Record<TeachingStrategy, [string, string]> = {
  direct: ["Direct explanation", "شرح مباشر"],
  step_by_step: ["Step-by-step", "خطوة بخطوة"],
  worked_example: ["Worked example", "مثال محلول"],
  inquiry: ["Inquiry", "استقصاء"],
  predict_explain: ["Predict and explain", "توقّع واشرح"],
  experiment: ["Interactive experiment", "تجربة تفاعلية"],
  socratic: ["Socratic questions", "أسئلة سقراطية"],
};
const ACTION_LABELS: Record<TeachingNextAction, [string, string]> = {
  explain: ["Explain", "اشرح"],
  ask: ["Ask", "اسأل"],
  investigate: ["Investigate", "استكشف"],
  reflect: ["Reflect", "تأمل"],
};

function stepFlow(canvas: TeachingCanvas, focus: number, onFocus: (index: number) => void, disabled: boolean,
  t: (en: string, ar: string) => string) {
  return <div className="rounded-2xl border border-violet-500/30 bg-background/80 p-4 sm:p-5" data-testid="live-teaching-canvas">
    <div className="mb-4 flex items-center gap-2 font-semibold text-violet-400"><BookOpen size={18} aria-hidden="true" />{t("Interactive teaching canvas", "مساحة التدريس التفاعلية")}</div>
    <ol className="space-y-3" aria-label={t("Grounded teaching sequence", "تسلسل تدريس مستند إلى المقرر")}>{canvas.nodes.map((node, index) => <li key={node.id}>
      <button type="button" disabled={disabled} aria-current={focus === index ? "step" : undefined} onClick={() => onFocus(index)}
        className={`w-full rounded-xl border p-3 text-start transition-colors focus-visible:outline-2 focus-visible:outline-ring ${focus === index ? "border-violet-400 bg-violet-500/15" : "border-border bg-card hover:border-violet-400/50"}`}>
        <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-violet-400">{index + 1}. {t(...SECTION_TITLES[node.kind])}</span>
        <span className="block whitespace-pre-line text-sm leading-relaxed">{node.text}</span>
      </button>
      {index < canvas.nodes.length - 1 && <span aria-hidden="true" className="ms-5 block h-3 border-s border-violet-500/40" />}
    </li>)}</ol>
  </div>;
}

/** Live, learner-owned teaching state; the existing Chat and formal check remain independent. */
export function LiveTeacher({ courseId, concept, disabled, style, detail, explanationLanguage, onCheck }: {
  courseId: string; concept: ConceptState; disabled?: boolean; style: TutorStyle; detail: TutorDetail;
  explanationLanguage?: "ar" | "en"; onCheck: () => void;
}) {
  const { t, text, language } = useLearningSession();
  const [session, setSession] = useState<TeachingSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [inputMode, setInputMode] = useState<"ask" | "respond">("respond");
  const [interactiveCanvas, setInteractiveCanvas] = useState<{ source: string; canvas: ComposableTeachingCanvas } | null>(null);
  const committedValues = useRef(new Map<string, number>());
  const objectiveId = concept.objective_id;

  useEffect(() => {
    let active = true;
    api.teachingSession(courseId, objectiveId).then(result => { if (active) { setSession(result.session); setLoading(false); } })
      .catch(() => { if (active) { setError(language === "ar" ? "التدريس غير متاح. يمكنك استخدام المحادثة واختبار الفهم." : "Teaching is unavailable. You can still use the Chat tab and formal check."); setLoading(false); } });
    return () => { active = false; };
  }, [courseId, objectiveId, language]);

  // After 20 seconds of waiting, say why: the AI service is usually busy, and the job is retried on its own.
  const waitKey = session?.waiting ? `${session.id}:${session.updated_at}` : null;
  const [slowKey, setSlowKey] = useState<string | null>(null);
  useEffect(() => {
    if (!waitKey) return;
    const timer = setTimeout(() => setSlowKey(waitKey), 20000);
    return () => clearTimeout(timer);
  }, [waitKey]);
  const slow = waitKey !== null && slowKey === waitKey;

  // Poll on a steady interval while a segment is being prepared. A poll that still reports "waiting"
  // changes nothing the effect depends on, so a one-shot timer would stop polling after the first check.
  useEffect(() => {
    if (!session?.waiting) return;
    const timer = setInterval(() => {
      void api.teachingSession(courseId, objectiveId).then(result => {
        if (result.session) { setSession(result.session); if (!result.session.waiting) setBusy(false); }
      }).catch(() => { clearInterval(timer); setBusy(false); setError(language === "ar" ? "تعذر على المدرّس إكمال هذا الجزء. حاول لاحقاً." : "The teacher could not finish this segment. Retry shortly."); });
    }, 1500);
    return () => clearInterval(timer);
  }, [courseId, objectiveId, session?.waiting, language]);

  async function start() {
    if (busy || disabled) return;
    setBusy(true); setError("");
    try {
      const result = await api.startTeaching(courseId, { objective_id: objectiveId, locale: explanationLanguage ?? language,
        style, detail });
      setSession(result.session);
      if (!result.session.waiting) setBusy(false);
    } catch {
      setBusy(false); setError(t("The teacher could not start. Check your access or try again.", "تعذر بدء التدريس. تحقق من صلاحيتك أو حاول مجدداً."));
    }
  }

  async function act(action: "ask" | "respond" | "continue" | "focus" | "return", textValue?: string, index?: number) {
    if (!session || busy || disabled) return;
    setBusy(true); setError("");
    try {
      const result = await api.teachingAction(courseId, session.id, { action, ...(textValue ? { text: textValue } : {}), ...(index === undefined ? {} : { index }) });
      setSession(result.session);
      if (textValue) setDraft("");
      if (!result.session.waiting) setBusy(false);
    } catch {
      setBusy(false); setError(t("That teaching action could not be saved. Try again.", "تعذر حفظ إجراء التدريس. حاول مجدداً."));
    }
  }

  async function interact(componentId: string, value: number) {
    if (!session || busy || disabled) return;
    const key = `${session.id}:${componentId}`;
    if (committedValues.current.get(key) === value) return;
    committedValues.current.set(key, value);
    setBusy(true); setError("");
    try {
      const result = await api.teachingAction(courseId, session.id, { action: "interact", component_id: componentId, value });
      setSession(result.session);
      committedValues.current.set(key, value);
    } catch {
      committedValues.current.delete(key);
      setError(t("The canvas change could not be saved.", "تعذر حفظ تغيير مساحة التعلم."));
    }
    finally { setBusy(false); }
  }

  function previewInteraction(componentId: string, value: number) {
    if (!displayedComposableCanvas || !session) return;
    const updated = updateTeachingCanvas(displayedComposableCanvas, componentId, value);
    if (updated) setInteractiveCanvas({ source: session.updated_at, canvas: updated });
  }

  const canvas = session?.canvas?.kind === "cited_step_flow" && session.canvas.version === 1 ? session.canvas as TeachingCanvas : null;
  const displayedComposableCanvas = (interactiveCanvas?.source === session?.updated_at ? interactiveCanvas?.canvas : null) ??
    (session?.canvas?.kind === "composable" && session.canvas.version === 2 ? session.canvas : null);
  const teacherTurns = session?.turns.filter(turn => turn.role === "teacher") ?? [];
  const lastTurn = teacherTurns.at(-1);
  const interrupted = session?.turns.at(-1)?.kind === "ask";
  return <Card as="section" aria-label={t("Interactive teacher", "المدرّس التفاعلي")} className="overflow-hidden border-violet-500/30 bg-gradient-to-b from-violet-500/[.08] to-transparent p-0">
    <div className="border-b border-violet-500/20 px-5 py-5 sm:px-7">
      <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[.18em] text-violet-400"><Sparkles size={16} aria-hidden="true" />{t("Collaborative learning canvas", "مساحة التعلم التفاعلي")}</p>
      <h2 className="text-2xl font-semibold">{t("Learn with NOTCH Teacher", "تعلّم مع مدرّس نوتش")}</h2>
      {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1" && <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">Development preview · scripted teaching content, not live AI</p>}
      <p className="mt-2 text-sm text-muted-foreground">{t("Explore a grounded teaching sequence. Your responses here are informal and do not change mastery.", "استكشف شرحاً يستند إلى المقرر. إجاباتك هنا غير رسمية ولا تغيّر مستوى الإتقان.")}</p>
    </div>
    <div className="space-y-5 p-5 sm:p-7">
      {loading && <p role="status" className="text-muted-foreground">{t("Loading your teaching session…", "جار تحميل جلسة التدريس…")}</p>}
      {error && <p role="alert" className="text-danger-ink">{error}</p>}
      {!loading && !session && <div className="space-y-3"><p>{t("The teacher will begin with this released course objective and guide you through its ideas.", "سيبدأ المدرّس بهذا الهدف المنشور في المقرر ويرشدك خلال أفكاره.")}</p>
        <Button disabled={busy || disabled} onClick={() => void start()}><Sparkles aria-hidden="true" />{t("Start teaching", "ابدأ التدريس")}</Button></div>}
      {session && <>
        <p className="text-sm text-muted-foreground">{t("Current objective", "الهدف الحالي")}: <strong className="text-foreground">{text(concept.label)}</strong></p>
        {session.waiting && <p role="status" className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 text-sm">{t("The teacher is preparing a grounded segment…", "المدرّس يحضّر جزءاً يستند إلى المقرر…")}
          {slow && <span className="mt-2 block text-muted-foreground">{t("This is taking longer than usual because the AI service is busy. NOTCH keeps trying for up to three minutes; your session is saved, so you can leave and come back.", "يستغرق هذا وقتاً أطول من المعتاد لأن خدمة الذكاء الاصطناعي مشغولة. تواصل نوتش المحاولة لمدة تصل إلى ثلاث دقائق، وجلستك محفوظة فيمكنك المغادرة والعودة.")}</span>}</p>}
        {canvas && stepFlow(canvas, session.focus_index, index => { void act("focus", undefined, index); }, busy || !!disabled, t)}
        {session.pending_question && <p className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-sm">{t("Open teaching question", "سؤال التدريس المفتوح")}: {session.pending_question}</p>}
        {displayedComposableCanvas && <TeachingPrimitives canvas={displayedComposableCanvas} disabled={busy || !!disabled}
          onSlider={previewInteraction} onCommit={(id, value) => void interact(id, value)} />}
        {lastTurn && <div className="space-y-2 rounded-xl border bg-card p-4"><h3 className="font-semibold">{t("Teacher", "المدرّس")}</h3>
          {lastTurn.strategy && <p className="text-xs text-muted-foreground">
            {t("Approach", "الأسلوب")}: {t(...STRATEGY_LABELS[lastTurn.strategy])}
            {lastTurn.next_action && <> · {t("Next", "التالي")}: {t(...ACTION_LABELS[lastTurn.next_action])}</>}
          </p>}
          <p className="whitespace-pre-line text-sm leading-relaxed">{lastTurn.text}</p>
          {!!lastTurn.citations?.length && <p className="text-xs text-muted-foreground">{t("Course sources", "مصادر المقرر")}: {lastTurn.citations.join(", ")}</p>}</div>}
        {session.turns.length > 1 && <details className="rounded-xl border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("Teaching conversation", "محادثة التدريس")} · {session.turns.length}</summary>
          <ol className="mt-3 space-y-3">{session.turns.map((turn, index) => <li key={`${index}:${turn.kind}`} className="border-t pt-2">
            <strong>{turn.role === "student" ? t("You", "أنت") : turn.role === "teacher" ? t("Teacher", "المدرّس") : t("Status", "الحالة")}</strong>
            <p className="mt-1 whitespace-pre-line text-muted-foreground">{turn.text}</p>
          </li>)}</ol>
        </details>}
        {!session.waiting && teacherTurns.length === 0 && <div className="space-y-3 rounded-xl border bg-card p-4">
          <p role="alert" className="text-sm">{t("The teacher could not prepare this segment. Your session is saved, so you can try again.", "تعذّر على المدرّس تحضير هذا الجزء. جلستك محفوظة، ويمكنك المحاولة مرة أخرى.")}</p>
          <Button size="sm" disabled={busy || disabled} onClick={() => void act("continue")}>{t("Try again", "حاول مرة أخرى")}<ArrowRight aria-hidden="true" /></Button>
        </div>}
        {teacherTurns.length > 0 && <>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy || disabled} onClick={() => void act("continue")}>{t("Next teaching segment", "جزء التدريس التالي")}<ArrowRight aria-hidden="true" /></Button>
            <Button variant="outline" size="sm" disabled={busy || disabled} onClick={() => { setInputMode("ask"); }}>{t("Interrupt with a question", "قاطع بسؤال")}</Button>
            {interrupted && <Button variant="outline" size="sm" disabled={busy || disabled} onClick={() => void act("return")}>{t("Return to objective", "العودة إلى الهدف")}</Button>}
          </div>
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (draft.trim()) void act(inputMode, draft.trim()); }}>
            <label htmlFor="teaching-response" className="text-sm font-semibold">{inputMode === "ask" ? t("Ask the teacher", "اسأل المدرّس") : t("Respond to the teaching question", "أجب عن سؤال التدريس")}</label>
            <textarea id="teaching-response" rows={2} maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy || disabled}
              className="w-full rounded-xl border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-ring" />
            <Button type="submit" disabled={busy || disabled || !draft.trim()}>{inputMode === "ask" ? t("Ask", "اسأل") : t("Send informal response", "أرسل إجابة غير رسمية")}</Button>
          </form>
          {session.check_recommended && <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
            <span className="text-muted-foreground">{t("Ready to check your understanding? Only the separate formal check can produce eligible assessment evidence.", "هل أنت مستعد لاختبار فهمك؟ الاختبار الرسمي المنفصل وحده قد ينتج أدلة تقييم مؤهلة.")}</span>
            <Button onClick={onCheck}>{t("Open understanding check", "افتح اختبار الفهم")}</Button>
          </div>}
        </>}
      </>}
    </div>
  </Card>;
}
