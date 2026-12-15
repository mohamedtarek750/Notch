"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Check, ChevronDown, CircleHelp, Flag, Info, Layers, Lightbulb, ListChecks, ListOrdered, MessageCircleQuestion, PenLine, Sparkles, TriangleAlert, Undo2, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { ComposableTeachingCanvas, ConceptState, ExplanationSectionKind, Item, LabAction, LabId, TeachingActionName, TeachingCanvas, TeachingDetourDecision, TeachingNextAction, TeachingResponseInterpretation, TeachingSession, TeachingStrategy, TutorDetail, TutorStyle } from "@/services/api-types";
import { nextClientSequence } from "@/services/practice-session";
import { updateTeachingCanvas } from "@/services/teaching-canvas";
import { SECTION_TITLES } from "./explanation-sections";
import { LabPanel } from "./lab-frame";
import { PracticeCard } from "./practice-card";
import { STATE_LABELS, shownSegment, statusText, timelineEntries } from "./teaching-timeline";
import { TeachingPrimitives } from "./teaching-primitives";
import { useLearningSession } from "./session";
import styles from "./learning-page.module.css";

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

const READ_LABELS: Record<Exclude<TeachingResponseInterpretation, "not_assessed">, [string, string]> = {
  understood: ["You have got it", "فهمتها"],
  partially_understood: ["Partly there", "اقتربت"],
  possible_misconception: ["Let's look at this again", "لنراجع هذا معاً"],
  unclear: ["Not sure yet", "لم يتضح بعد"],
};

type Phase = "feedback" | "board" | "turn" | "check";
type Label = readonly [string, string];
type GuideStep = { phase: Phase; label: Label };

const SECTION_ICONS: Record<ExplanationSectionKind, LucideIcon> = { key_idea: Lightbulb, step: ListOrdered, example: Layers, common_mistake: TriangleAlert, summary: ListChecks };

/** One section of a course session's board at a time, as a titled block; finished sections stay as chips to go back to. */
function stepBoard(canvas: TeachingCanvas, focus: number, onFocus: (index: number) => void, disabled: boolean,
  t: (en: string, ar: string) => string) {
  const node = canvas.nodes[focus];
  const Icon = node ? SECTION_ICONS[node.kind] : null;
  return <div role="group" className={styles.stepBoard} data-testid="live-teaching-canvas" aria-label={t("Interactive teaching canvas", "سبورة التدريس التفاعلية")}>
    <ol className={styles.stepChips} aria-label={t("Grounded teaching sequence", "تسلسل تدريس مستند إلى المقرر")}>{canvas.nodes.map((item, index) =>
      <li key={item.id}><button type="button" disabled={disabled} aria-current={focus === index ? "step" : undefined} data-done={index < focus || undefined} onClick={() => onFocus(index)}>
        {index < focus ? <Check aria-hidden="true" /> : <span aria-hidden="true">{index + 1}</span>}<bdi>{t(...SECTION_TITLES[item.kind])}</bdi>
      </button></li>)}</ol>
    {node && Icon && <section key={node.id} className={styles.keyBlock} data-kind={node.kind}>
      <h3 className={styles.keyHead}><Icon aria-hidden="true" /><bdi>{t(...SECTION_TITLES[node.kind])}</bdi></h3>
      <p className={styles.keyText} dir="auto">{node.text}</p>
    </section>}
  </div>;
}

/** Live, learner-owned teaching state; the existing Chat and formal check remain independent. */
export function LiveTeacher({ courseId, concept, disabled, style, detail, explanationLanguage, onCheck, onAnswered, onDetour, onActivity, refresh = 0 }: {
  courseId: string; concept: ConceptState; disabled?: boolean; style: TutorStyle; detail: TutorDetail;
  explanationLanguage?: "ar" | "en"; onCheck: () => void; onAnswered?: () => void;
  /** Phase 6: the learner started or left a prerequisite check from the session; the page shows or hides it. */
  onDetour?: () => void;
  /** Phase 7: an activity the learner explicitly chose (counted for personalization, D-LS1). */
  onActivity?: (activity: "lab" | "checkpoint") => void;
  /** Bumped by the page when learning evidence changed (a check closed, for example); the session is read again. */
  refresh?: number;
}) {
  const { t, text, language } = useLearningSession();
  const [session, setSession] = useState<TeachingSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [inputMode, setInputMode] = useState<"ask" | "respond">("respond");
  const [interactiveCanvas, setInteractiveCanvas] = useState<{ source: string; canvas: ComposableTeachingCanvas } | null>(null);
  // A revisited timeline segment, tied to the session version it was chosen in (see shownSegment).
  const [view, setView] = useState<{ at: string; index: number } | null>(null);
  const committedValues = useRef(new Map<string, number>());
  const objectiveId = concept.objective_id;

  // Phase 8 (B9): ids and fixed choices only; the server keeps them only once the privacy review enabled them.
  function reportLab(sessionId: string, lab: LabId, action: LabAction) {
    api.studioEvent(courseId, { event_type: "lab_interaction", teaching_session_id: sessionId, lab_id: lab, action }, nextClientSequence()).catch(() => undefined);
  }
  /** A checkpoint is reported when this action opened it (a repeated request returns the same open question). */
  function reportCheckpoint(result: TeachingSession, before: string | undefined) {
    const deliveryId = result.checkpoint?.delivery_id;
    if (!deliveryId || deliveryId === before) return;
    api.studioEvent(courseId, { event_type: "teaching_checkpoint", teaching_session_id: result.id, delivery_id: deliveryId }, nextClientSequence()).catch(() => undefined);
  }

  useEffect(() => {
    let active = true;
    api.teachingSession(courseId, objectiveId).then(result => { if (active) { setSession(result.session); setLoading(false); } })
      .catch(() => { if (active) { setError(language === "ar" ? "التدريس غير متاح. يمكنك استخدام المحادثة واختبار الفهم." : "Teaching is unavailable. You can still use the Chat tab and formal check."); setLoading(false); } });
    return () => { active = false; };
  }, [courseId, objectiveId, language, refresh]);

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
        if (result.session) setSession(result.session);
      }).catch(() => { clearInterval(timer); setError(language === "ar" ? "تعذر على المدرّس إكمال هذا الجزء. حاول لاحقاً." : "The teacher could not finish this segment. Retry shortly."); });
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
      setBusy(false);
    } catch {
      setBusy(false); setError(t("The teacher could not start. Check your access or try again.", "تعذر بدء التدريس. تحقق من صلاحيتك أو حاول مجدداً."));
    }
  }

  async function act(action: Exclude<TeachingActionName, "interact">, textValue?: string, index?: number) {
    if (!session || busy || disabled) return;
    setBusy(true); setError("");
    try {
      const result = await api.teachingAction(courseId, session.id, { action, ...(textValue ? { text: textValue } : {}), ...(index === undefined ? {} : { index }) });
      setSession(result.session);
      if (action === "checkpoint") reportCheckpoint(result.session, session.checkpoint?.delivery_id);
      if (textValue) { setDraft(""); setInputMode("respond"); }
      setBusy(false);
    } catch {
      setBusy(false); setError(t("That teaching action could not be saved. Try again.", "تعذر حفظ إجراء التدريس. حاول مجدداً."));
    }
  }

  async function detour(decision: TeachingDetourDecision) {
    if (!session || busy || disabled) return;
    setBusy(true); setError("");
    try {
      const result = await api.teachingAction(courseId, session.id, { action: "detour", decision });
      setSession(result.session);
      if (decision !== "decline") onDetour?.();
    } catch {
      setError(t("That choice could not be saved. Try again.", "تعذر حفظ هذا الاختيار. حاول مجدداً."));
    } finally { setBusy(false); }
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
  const timeline = timelineEntries(session?.turns ?? []);
  const { entry: shown, revisiting } = shownSegment(timeline, view, session?.updated_at);
  // Progressive reveal of the current board; a server that does not report it shows the whole board.
  const [openLab, setOpenLab] = useState<LabId | null>(null);
  const labs = session?.labs ?? [];
  const lastStep = session?.last_reveal_step ?? 0;
  const revealStep = Math.min(session?.reveal_step ?? lastStep, lastStep);
  const shownTurn = shown?.turn;
  const interrupted = session?.turns.at(-1)?.kind === "ask";
  const waiting = !!session?.waiting;
  // Actions that need the teacher wait for the segment being prepared; a question can interrupt it.
  const locked = busy || !!disabled || waiting;
  const state = session?.state ?? (teacherTurns.length ? "explaining" : "initializing");
  const assessing = state === "assessing";
  const remediating = state === "remediating";
  const offer = session?.detour?.status === "offered" ? session.detour : null;
  const activeDetour = session?.detour?.status === "active" ? session.detour : null;
  const checkpoint = session?.checkpoint ?? null;
  // A checkpoint answered in this view stays on screen with its result until the learner moves on.
  const [answeredHere, setAnsweredHere] = useState<string | null>(null);
  const sessionId = session?.id;
  // The practice card keeps the client it mounts with (one per delivery); the question it opens is the
  // one already delivered, and only a missing one is asked for again (the server returns the same delivery).
  const openItem = checkpoint && !checkpoint.answered ? checkpoint.item : undefined;
  const checkpointClient = useMemo(() => sessionId ? {
    next: async (): Promise<Item> => {
      if (openItem) return openItem;
      const result = await api.teachingAction(courseId, sessionId, { action: "checkpoint" });
      setSession(result.session);
      const item = result.session.checkpoint?.item;
      if (!item) throw new Error(t("This question is no longer available.", "لم يعد هذا السؤال متاحاً."));
      return item;
    },
    attempt: api.attempt, hint: api.hint,
  } : null, [courseId, sessionId, t, openItem]);
  async function checkpointAnswered(deliveryId: string) {
    setAnsweredHere(deliveryId);
    onAnswered?.();
    try { const result = await api.teachingSession(courseId, objectiveId); if (result.session) setSession(result.session); } catch { /* the next action resyncs */ }
  }
  // The guided lesson: one learning step at a time. The board sections (or reveal steps) are the server's;
  // the learner's place among the steps after the board is kept here, per teacher segment.
  const [stage, setStage] = useState<{ key: string; phase: Phase } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  const detailsId = useId();
  const thinkId = useId();
  const segmentKey = session ? `${session.id}:${teacherTurns.length}` : "";
  const latest = teacherTurns.at(-1);
  const feedbackSegment = latest?.kind === "respond";
  const studentAnswer = feedbackSegment ? session?.turns.findLast(turn => turn.role === "student" && turn.kind === "respond") : undefined;
  const hasTurn = !!session?.pending_question;
  const boardSteps: Label[] = canvas
    ? canvas.nodes.map(node => SECTION_TITLES[node.kind])
    : displayedComposableCanvas && lastStep > 0
      ? Array.from({ length: lastStep + 1 }, (_, index) => [`Board ${index + 1}`, `السبورة ${index + 1}`] as const)
      : [["Learn", "تعلّم"] as const];
  const steps: GuideStep[] = [
    ...(feedbackSegment ? [{ phase: "feedback" as const, label: ["Feedback", "ملاحظات المدرّس"] as const }] : []),
    ...boardSteps.map(label => ({ phase: "board" as const, label })),
    ...(hasTurn ? [{ phase: "turn" as const, label: ["Your turn", "دورك"] as const }] : []),
    { phase: "check", label: ["Check", "تحقّق"] },
  ];
  const boardIndex = canvas ? Math.min(Math.max(session?.focus_index ?? 0, 0), canvas.nodes.length - 1) : displayedComposableCanvas && lastStep > 0 ? revealStep : 0;
  const storedPhase = stage?.key === segmentKey ? stage.phase : feedbackSegment ? "feedback" : "board";
  const phase: Phase = checkpoint ? "check" : storedPhase === "turn" && !hasTurn ? "check" : storedPhase;
  const offset = feedbackSegment ? 1 : 0;
  const stepIndex = phase === "feedback" ? 0 : phase === "board" ? offset + boardIndex : phase === "turn" ? offset + boardSteps.length : steps.length - 1;
  const goPhase = (next: Phase) => setStage({ key: segmentKey, phase: next });
  function goStep(index: number) {
    const step = steps[index];
    goPhase(step.phase);
    const section = index - offset;
    if (step.phase !== "board" || section === boardIndex) return;
    if (canvas) void act("focus", undefined, section);
    else if (lastStep > 0) void act("reveal", undefined, section);
  }
  const guided = !!session && teacherTurns.length > 0 && !revisiting;
  const showSteps = guided && !assessing && !checkpoint && !remediating;
  // During a prerequisite check the lesson stays in view, read only, at the step the learner left.
  const boardShown = guided && !checkpoint && (remediating || (showSteps && phase === "board"));
  const asking = inputMode === "ask" && !waiting;
  const nextLabel = (index: number) => t(`Next: ${steps[index].label[0]}`, `التالي: ${steps[index].label[1]}`);
  const readSeconds = shownTurn ? Math.max(10, Math.round(shownTurn.text.split(/\s+/).length / 200 * 6) * 10) : 0;

  let primary: ReactNode = null;
  if (showSteps && !asking) {
    if (phase === "feedback") primary = <button type="button" className={styles.primaryAction} disabled={busy || !!disabled} onClick={() => goPhase("board")}>{nextLabel(1)}<ArrowRight aria-hidden="true" /></button>;
    else if (phase === "board" && boardIndex < boardSteps.length - 1) primary = <button type="button" className={styles.primaryAction} disabled={locked}
      onClick={() => void (canvas ? act("focus", undefined, boardIndex + 1) : act("reveal"))}>{nextLabel(stepIndex + 1)}<ArrowRight aria-hidden="true" /></button>;
    else if (phase === "board") primary = <button type="button" className={styles.primaryAction} disabled={busy || !!disabled} onClick={() => goPhase(hasTurn ? "turn" : "check")}>{nextLabel(stepIndex + 1)}<ArrowRight aria-hidden="true" /></button>;
    else if (phase !== "turn") primary = <button type="button" className={styles.primaryAction} disabled={locked} aria-label={t("Start the check: graded checkpoint", "ابدأ التحقق: سؤال تحقق محسوب")}
      onClick={() => { onActivity?.("checkpoint"); void act("checkpoint"); }}>{t("Start the check", "ابدأ التحقق")}<ArrowRight aria-hidden="true" /></button>;
  }

  return <Card as="section" aria-label={t("Interactive teacher", "المدرّس التفاعلي")} className={`${styles.teacher} overflow-hidden p-0`}>
    <div className={styles.guideHead}>
      <div className={styles.guideTop}>
        <p className={styles.guideBrand}><Sparkles size={15} aria-hidden="true" />{t("Guided lesson", "الدرس الموجّه")}</p>
        <h2 className="sr-only">{t("Guided lesson", "الدرس الموجّه")}</h2>
        <button type="button" className={styles.infoButton} aria-expanded={detailsOpen} aria-controls={detailsId} aria-label={t("Lesson details", "تفاصيل الدرس")} onClick={() => setDetailsOpen(!detailsOpen)}>
          {detailsOpen ? <X aria-hidden="true" /> : <Info aria-hidden="true" />}</button>
      </div>
      {showSteps && <>
        <ol className={styles.stepBar} aria-label={t("Lesson steps", "خطوات الدرس")}>{steps.map((step, index) => <li key={index}>
          <button type="button" disabled={busy || !!disabled || (step.phase === "board" && index - offset !== boardIndex && waiting)} aria-current={index === stepIndex ? "step" : undefined}
            data-state={index < stepIndex ? "done" : index === stepIndex ? "current" : undefined} aria-label={t(`Step ${index + 1}: ${step.label[0]}`, `الخطوة ${index + 1}: ${step.label[1]}`)} onClick={() => goStep(index)} />
        </li>)}</ol>
        <p className={styles.stepLabel} data-testid="lesson-step">{t(`Step ${stepIndex + 1} of ${steps.length}`, `الخطوة ${stepIndex + 1} من ${steps.length}`)} · <b>{t(...steps[stepIndex].label)}</b></p>
      </>}
      <div id={detailsId} hidden={!detailsOpen} role="region" aria-label={t("Lesson details", "تفاصيل الدرس")} className={styles.details}>
        {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1" && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">Development preview · scripted teaching content, not live AI</p>}
        {session && <p data-testid="teaching-state"><span>{t("Now", "الآن")}: {t(...STATE_LABELS[state])}</span></p>}
        {shownTurn?.strategy && <p><span>{t("Approach", "الأسلوب")}: {t(...STRATEGY_LABELS[shownTurn.strategy])}
          {shownTurn.next_action && <> · {t("Next", "التالي")}: {t(...ACTION_LABELS[shownTurn.next_action])}</>}</span></p>}
        {!!shownTurn?.citations?.length && <p><span>{t("Course sources", "مصادر المقرر")}: {shownTurn.citations.join(", ")}</span></p>}
        {timeline.length > 1 && <nav className={styles.timeline} aria-label={t("Session timeline", "مسار الجلسة")} data-testid="session-timeline">
          <h3>{t("Session timeline", "مسار الجلسة")}</h3>
          <ol>{timeline.map(item => <li key={item.index}>
            <button type="button" aria-current={shown?.index === item.index ? "step" : undefined}
              onClick={() => { setDetailsOpen(false); setView(session && item.index !== timeline.length - 1 ? { at: session.updated_at, index: item.index } : null); }}>
              <span>{item.index + 1}</span>
              <span>{t(...item.label)}{item.turn.strategy && <> · {t(...STRATEGY_LABELS[item.turn.strategy])}</>}</span>
            </button>
          </li>)}</ol>
        </nav>}
        <p>{t("Grounded teaching · informal responses do not change mastery.", "تدريس مستند إلى المقرر · الإجابات غير الرسمية لا تغيّر الإتقان.")}</p>
        {session && state !== "completed" && <button type="button" disabled={locked} aria-label={t("Finish this session", "إنهاء الجلسة")} onClick={() => { setDetailsOpen(false); void act("complete"); }}><Flag aria-hidden="true" />{t("Finish this session", "إنهاء الجلسة")}</button>}
      </div>
    </div>
    <div className="space-y-5 p-5 sm:p-7">
      {loading && <p role="status" className="text-muted-foreground">{t("Loading your teaching session…", "جار تحميل جلسة التدريس…")}</p>}
      {error && <p role="alert" className="text-danger-ink">{error}</p>}
      {!loading && !session && <div className="space-y-3"><p>{t("The teacher will begin with this released course objective and guide you through its ideas.", "سيبدأ المدرّس بهذا الهدف المنشور في المقرر ويرشدك خلال أفكاره.")}</p>
        <Button disabled={busy || disabled} onClick={() => void start()}><Sparkles aria-hidden="true" />{t("Start teaching", "ابدأ التدريس")}</Button></div>}
      {session && <>
        <p className="sr-only">{t("Current objective", "الهدف الحالي")}: <strong className="text-foreground">{text(concept.label)}</strong></p>
        {session.waiting && <p role="status" className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 text-sm">{t("The teacher is preparing a grounded segment…", "المدرّس يحضّر جزءاً يستند إلى المقرر…")}
          {slow && <span className="mt-2 block text-muted-foreground">{t("This is taking longer than usual because the AI service is busy. NOTCH keeps trying for up to three minutes; your session is saved, so you can leave and come back.", "يستغرق هذا وقتاً أطول من المعتاد لأن خدمة الذكاء الاصطناعي مشغولة. تواصل نوتش المحاولة لمدة تصل إلى ثلاث دقائق، وجلستك محفوظة فيمكنك المغادرة والعودة.")}</span>}</p>}
        {revisiting && shown && <p role="status" className={styles.revisiting}>
          {t(`Reviewing segment ${shown.index + 1} of ${timeline.length}. The canvas and the open question belong to the latest segment.`, `تراجع الجزء ${shown.index + 1} من ${timeline.length}. مساحة التدريس والسؤال المفتوح يخصّان أحدث جزء.`)}
          <Button size="sm" variant="outline" onClick={() => setView(null)}>{t("Back to the latest segment", "العودة إلى أحدث جزء")}</Button>
        </p>}
        {revisiting && shownTurn && <div className={styles.explainBody} data-testid="teacher-segment"><p dir="auto">{shownTurn.text}</p></div>}
        {revisiting && shownTurn?.board && <div className="space-y-2" data-testid="segment-board">
          <p className="text-xs text-muted-foreground">{t("The board from this segment (read only).", "سبورة هذا الجزء (للقراءة فقط).")}</p>
          <TeachingPrimitives canvas={shownTurn.board} disabled onSlider={() => {}} onCommit={() => {}} heading={text(concept.label)} />
        </div>}
        {activeDetour && <section className={`${styles.checkpoint} space-y-3`} aria-label={t("Prerequisite check", "فحص المتطلب السابق")} data-testid="detour-active">
          <h3 className="font-semibold">{t("Checking a prerequisite", "فحص متطلب سابق")}: <bdi>{text(activeDetour.prerequisite.label)}</bdi></h3>
          <p role="status" className="text-sm text-muted-foreground">{t("The teacher is waiting here. Answer the questions of the prerequisite check above; when it ends, you continue from this same step.", "المدرّس ينتظرك هنا. أجب عن أسئلة فحص المتطلب السابق في الأعلى، وعندما ينتهي تتابع من الخطوة نفسها.")}</p>
          <Button size="sm" variant="outline" disabled={busy || !!disabled} onClick={() => void detour("return")}>{t("Back to the lesson now", "العودة إلى الدرس الآن")}</Button>
        </section>}
        {offer && !revisiting && <section className={`${styles.checkpoint} space-y-3`} aria-label={t("Suggested prerequisite check", "فحص مقترح لمتطلب سابق")} data-testid="detour-offer">
          <h3 className="font-semibold">{t("A short check may help", "قد يساعدك فحص قصير")}</h3>
          <p className="text-sm">{t(`You missed ${offer.wrong_answers} graded questions in this session. This idea builds on `, `لم تُصب في ${offer.wrong_answers} من أسئلة التحقق في هذه الجلسة. تعتمد هذه الفكرة على `)}<bdi className="font-semibold">{text(offer.prerequisite.label)}</bdi>{t(". A short check of it can show whether a gap is in the way. Your lesson stays here, and you can come back at any time.", ". يمكن لفحص قصير أن يبيّن إن كانت هناك فجوة تعيقك. يبقى درسك هنا، ويمكنك العودة في أي وقت.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={locked} onClick={() => void detour("accept")}>{t("Check the prerequisite", "افحص المتطلب السابق")}</Button>
            <Button size="sm" variant="outline" disabled={locked} onClick={() => void detour("decline")}>{t("Keep learning here", "تابع التعلّم هنا")}</Button>
          </div>
        </section>}
        {showSteps && state === "completed" && <p role="status" className="text-sm text-muted-foreground">{t("You finished this teaching session. You can continue or ask a question at any time.", "أنهيت جلسة التدريس هذه. يمكنك المتابعة أو طرح سؤال في أي وقت.")}</p>}
        {showSteps && phase === "feedback" && latest && <div className={styles.feedback} data-testid="teacher-feedback">
          <p className={styles.feedbackHead}><Check aria-hidden="true" />{t("Teacher", "المدرّس")}{latest.response_interpretation && latest.response_interpretation !== "not_assessed" && <> · {t(...READ_LABELS[latest.response_interpretation])}</>}</p>
          <p className={styles.feedbackText} dir="auto">{latest.text}</p>
          {studentAnswer && <p className={styles.feedbackYou}><span>{t("You wrote", "كتبت")}</span><bdi dir="auto">{studentAnswer.text}</bdi></p>}
        </div>}
        {boardShown && <>
          {canvas && stepBoard(canvas, boardIndex, index => { void act("focus", undefined, index); }, locked || remediating, t)}
          {displayedComposableCanvas && <TeachingPrimitives canvas={displayedComposableCanvas} disabled={locked || remediating}
            onSlider={previewInteraction} onCommit={(id, value) => void interact(id, value)} revealed={revealStep} heading={text(concept.label)} />}
          {shownTurn && <details className={styles.explain} data-testid="teacher-segment" open={explainOpen} onToggle={event => setExplainOpen(event.currentTarget.open)}>
            <summary><BookOpen aria-hidden="true" /><span>{t("Teacher's explanation", "شرح المدرّس")}</span><small>{t(`${readSeconds} sec read`, `قراءة ${readSeconds} ثانية`)}</small><ChevronDown aria-hidden="true" className={styles.explainChevron} /></summary>
            <div className={styles.explainBody}><p dir="auto">{shownTurn.text}</p>
              {!!shownTurn.citations?.length && <small>{t("Source", "المصدر")}: {shownTurn.citations.join(", ")}</small>}</div>
          </details>}
          {labs.length > 0 && !remediating && <div className="space-y-3" data-testid="teaching-labs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{t("Labs from your instructor", "مختبرات من مدرّس المقرر")}</span>
              {labs.map(id => <Button key={id} size="sm" variant={openLab === id ? "default" : "outline"} aria-pressed={openLab === id}
                onClick={() => { if (openLab !== id) { onActivity?.("lab"); reportLab(session.id, id, "opened"); } setOpenLab(openLab === id ? null : id); }}>{id === "function-derivative" ? t("Function and derivative explorer", "مستكشف الدالة والمشتقة") : t("Activation and gradient-step lab", "مختبر التنشيط وخطوة التدرّج")}</Button>)}
            </div>
            {openLab && labs.includes(openLab) && <LabPanel key={openLab} id={openLab} disabled={busy || !!disabled}
              onUse={() => reportLab(session.id, openLab, "used")}
              onAsk={text => { reportLab(session.id, openLab, "asked"); void act("ask", text); }} />}
          </div>}
        </>}
        {showSteps && phase === "turn" && <section className={styles.thinkCard} aria-labelledby={thinkId}>
          <h3 id={thinkId} className={styles.thinkHead}><CircleHelp aria-hidden="true" />{t("Let's think together", "لنفكّر معاً")}</h3>
          <p className={styles.thinkQuestion}><span className="sr-only">{t("Open teaching question", "سؤال التدريس المفتوح")}: </span><bdi>{session.pending_question}</bdi></p>
          {!asking && !waiting && <form id="teaching-answer" className={styles.thinkForm} onSubmit={event => { event.preventDefault(); if (draft.trim()) void act("respond", draft.trim()); }}>
            <label htmlFor="teaching-response" className="sr-only">{t("Respond to the teaching question", "أجب عن سؤال التدريس")}</label>
            <textarea id="teaching-response" rows={2} maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy || !!disabled || state === "completed"}
              placeholder={t("Write your answer here…", "اكتب إجابتك هنا…")} className={styles.answerInput} />
            <button type="submit" className={styles.roundSend} aria-label={t("Send answer", "أرسل إجابتك")} title={t("Send answer", "أرسل إجابتك")}
              disabled={busy || !!disabled || !draft.trim() || waiting || state === "completed"}><ArrowRight aria-hidden="true" /></button>
          </form>}
          {!asking && !waiting && <p className={styles.footNote}>{t("Practice answer: it never changes your mastery.", "إجابة تدريبية لا تغيّر مستوى إتقانك.")}</p>}
        </section>}
        {showSteps && phase === "check" && <div className={styles.nextCard}>
          <small>{t("Next step · counts toward mastery", "الخطوة التالية · تُحتسب في إتقانك")}</small>
          <b>{t("Understanding check", "اختبار الفهم")}</b>
          <p>{t("One question from your course's question bank. The teacher waits while you answer.", "سؤال واحد من بنك أسئلة مقررك، وينتظرك المدرّس حتى تجيب.")}</p>
        </div>}
        {!session.waiting && teacherTurns.length === 0 && <div className="space-y-3 rounded-xl border bg-card p-4">
          <p role="alert" className="text-sm">{t("The teacher could not prepare this segment. Your session is saved, so you can try again.", "تعذّر على المدرّس تحضير هذا الجزء. جلستك محفوظة، ويمكنك المحاولة مرة أخرى.")}</p>
          <Button size="sm" disabled={locked} onClick={() => void act("continue")}>{t("Try again", "حاول مرة أخرى")}<ArrowRight aria-hidden="true" /></Button>
        </div>}
        {checkpoint && checkpointClient && !revisiting && <section className={`${styles.checkpoint} space-y-3`} aria-label={t("Graded checkpoint", "سؤال تحقق محسوب")} data-testid="teaching-checkpoint">
          <h3 className="font-semibold">{t("Graded checkpoint", "سؤال تحقق محسوب")}</h3>
          <p className="text-sm text-muted-foreground">{t("One question from the course's approved question bank. Your answer counts toward your mastery. The teacher waits until you answer or leave the question.", "سؤال واحد من بنك أسئلة المقرر المعتمد، وتُحتسب إجابتك في مستوى إتقانك. ينتظر المدرّس حتى تجيب أو تغادر السؤال.")}</p>
          {checkpoint.unavailable
            ? <p role="status">{t("This question is no longer available. Leave it and continue the lesson.", "لم يعد هذا السؤال متاحاً. غادره وتابع الدرس.")}</p>
            : (!checkpoint.answered || answeredHere === checkpoint.delivery_id)
              ? <PracticeCard key={checkpoint.delivery_id} courseId={courseId} objectiveId={objectiveId} client={checkpointClient} single autoStart disabled={disabled}
                  onAnswered={() => { void checkpointAnswered(checkpoint.delivery_id); }} />
              : <p role="status">{checkpoint.is_correct ? t("You answered this checkpoint correctly.", "أجبت عن سؤال التحقق إجابة صحيحة.") : t("You answered this checkpoint. The teacher will revisit the idea.", "أجبت عن سؤال التحقق، وسيعيد المدرّس تناول الفكرة.")}</p>}
          <div className="flex flex-wrap gap-2">
            {checkpoint.answered
              ? <Button size="sm" disabled={locked} onClick={() => void act("continue")}>{t("Continue teaching", "تابع التدريس")}<ArrowRight aria-hidden="true" /></Button>
              : <Button variant="outline" size="sm" disabled={locked} onClick={() => void act("return")}>{t("Leave the question", "غادر السؤال")}</Button>}
          </div>
        </section>}
        {showSteps && (asking || waiting) && <form className={styles.answerPaper} onSubmit={event => { event.preventDefault(); if (draft.trim()) void act("ask", draft.trim()); }}>
          <label htmlFor="teaching-question" className={styles.answerLabel}>{waiting ? t("Interrupt with a question", "قاطع بسؤال") : t("Ask the teacher", "اسأل المدرّس")}</label>
          <textarea id="teaching-question" rows={2} maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy || !!disabled}
            placeholder={t("Write your question here…", "اكتب سؤالك هنا…")} className={styles.answerInput} />
          <div className={styles.answerFoot}><span />
            <button type="submit" className={styles.answerSend} disabled={busy || !!disabled || !draft.trim()}><PenLine aria-hidden="true" />{t("Ask", "اسأل")}</button></div>
        </form>}
        {showSteps && <div className={styles.foot}>
          {primary}
          <div className={styles.footLinks}>
            {asking
              ? <button type="button" onClick={() => setInputMode("respond")}>{t("Cancel the question", "ألغِ السؤال")}</button>
              : !waiting && <button type="button" disabled={busy || !!disabled} aria-label={t("Ask: interrupt with a question", "اسأل: قاطع بسؤال")} onClick={() => setInputMode("ask")}><MessageCircleQuestion aria-hidden="true" />{t("Ask a question", "اسأل سؤالاً")}</button>}
            {interrupted && <button type="button" disabled={locked} aria-label={t("Back: return to objective", "عودة: العودة إلى الهدف")} onClick={() => void act("return")}><Undo2 aria-hidden="true" />{t("Back to the lesson", "العودة إلى الدرس")}</button>}
            {phase === "board" && displayedComposableCanvas && lastStep > 0 && revealStep < lastStep && <button type="button" disabled={locked} onClick={() => void act("reveal", undefined, lastStep)}>{t("Show the whole board", "اعرض السبورة كاملة")}</button>}
            {phase === "board" && displayedComposableCanvas && revealStep > 0 && revealStep >= lastStep && <button type="button" disabled={locked} onClick={() => void act("reveal", undefined, 0)}>{t("Replay from the first step", "أعد العرض من الخطوة الأولى")}</button>}
            {phase === "turn" && !waiting && <button type="button" disabled={busy || !!disabled} onClick={() => goPhase("check")}>{t("Skip to the check", "تخطَّ إلى التحقق")}</button>}
            {phase === "check" && <button type="button" disabled={locked} aria-label={t("Next teaching segment", "التالي: جزء التدريس التالي")} onClick={() => void act("continue")}>{t("Continue the lesson", "تابع الدرس")}</button>}
            {phase === "check" && session.check_recommended && <button type="button" onClick={onCheck}>{t("Open understanding check", "افتح اختبار الفهم")}</button>}
          </div>
        </div>}
        {session.turns.length > 1 && <details className="rounded-xl border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("Teaching conversation", "محادثة التدريس")} · {session.turns.length}</summary>
          <ol className="mt-3 space-y-3">{session.turns.map((turn, index) => <li key={`${index}:${turn.kind}`} className="border-t pt-2">
            <strong>{turn.role === "student" ? t("You", "أنت") : turn.role === "teacher" ? t("Teacher", "المدرّس") : t("Status", "الحالة")}</strong>
            <p className="mt-1 whitespace-pre-line text-muted-foreground">{turn.role === "system" && statusText(turn) ? t(...statusText(turn)!) : turn.text}</p>
          </li>)}</ol>
        </details>}
      </>}
    </div>
  </Card>;
}
