"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, ClipboardCheck, Flag, MessageCircleQuestion, PenLine, Sparkles, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { ComposableTeachingCanvas, ConceptState, Item, LabAction, LabId, TeachingActionName, TeachingCanvas, TeachingDetourDecision, TeachingNextAction, TeachingSession, TeachingStrategy, TutorDetail, TutorStyle } from "@/services/api-types";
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

function stepFlow(canvas: TeachingCanvas, focus: number, onFocus: (index: number) => void, disabled: boolean,
  t: (en: string, ar: string) => string, heading: string) {
  const last = canvas.nodes.length - 1;
  return <div role="group" className={styles.board} data-testid="live-teaching-canvas" aria-label={t("Interactive teaching canvas", "سبورة التدريس التفاعلية")}>
    <p className={styles.boardTitle} aria-hidden="true">{heading}</p>
    <ol className={styles.stepFlow} aria-label={t("Grounded teaching sequence", "تسلسل تدريس مستند إلى المقرر")}>{canvas.nodes.map((node, index) =>
      <li key={node.id} className={styles.stepItem} data-ink={index % 6} style={{ "--step": index } as CSSProperties}>
        <button type="button" disabled={disabled} aria-current={focus === index ? "step" : undefined} onClick={() => onFocus(index)} className={styles.stepCard}>
          <span className={styles.stepTitle}><span aria-hidden="true" className={styles.stepNumber}>{index + 1}</span><bdi>{t(...SECTION_TITLES[node.kind])}</bdi></span>
          <span className={styles.stepText} dir="auto">{node.text}</span>
        </button>
        {index < last && <svg aria-hidden="true" className={styles.stepArrow} viewBox="0 0 40 36"><path d="M20 3c-9 8 8 15 0 27" /><path d="M13 24l7 7 7-7" /></svg>}
      </li>)}</ol>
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
  const mode = waiting ? "ask" : inputMode;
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
  return <Card as="section" aria-label={t("Interactive teacher", "المدرّس التفاعلي")} className={`${styles.teacher} overflow-hidden p-0`}>
    <div className="border-b border-violet-500/20 px-5 py-5 sm:px-7">
      <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[.18em] text-violet-400"><Sparkles size={16} aria-hidden="true" />{t("NOTCH Teacher", "مدرّس نوتش")}</p>
      <h2 className="sr-only">{t("Learn with NOTCH Teacher", "تعلّم مع مدرّس نوتش")}</h2>
      {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW === "1" && <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">Development preview · scripted teaching content, not live AI</p>}
      <p className="mt-2 text-sm text-muted-foreground">{t("Grounded teaching · informal responses do not change mastery.", "تدريس مستند إلى المقرر · الإجابات غير الرسمية لا تغيّر الإتقان.")}</p>
      {session && <p className="mt-1 text-xs font-semibold text-violet-400" data-testid="teaching-state">{t("Now", "الآن")}: {t(...STATE_LABELS[state])}</p>}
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
        {timeline.length > 1 && <nav className={styles.timeline} aria-label={t("Session timeline", "مسار الجلسة")} data-testid="session-timeline">
          <h3>{t("Session timeline", "مسار الجلسة")}</h3>
          <ol>{timeline.map(item => <li key={item.index}>
            <button type="button" aria-current={shown?.index === item.index ? "step" : undefined}
              onClick={() => setView(session && item.index !== timeline.length - 1 ? { at: session.updated_at, index: item.index } : null)}>
              <span>{item.index + 1}</span>
              <span>{t(...item.label)}{item.turn.strategy && <> · {t(...STRATEGY_LABELS[item.turn.strategy])}</>}</span>
            </button>
          </li>)}</ol>
        </nav>}
        {revisiting && shown && <p role="status" className={styles.revisiting}>
          {t(`Reviewing segment ${shown.index + 1} of ${timeline.length}. The canvas and the open question belong to the latest segment.`, `تراجع الجزء ${shown.index + 1} من ${timeline.length}. مساحة التدريس والسؤال المفتوح يخصّان أحدث جزء.`)}
          <Button size="sm" variant="outline" onClick={() => setView(null)}>{t("Back to the latest segment", "العودة إلى أحدث جزء")}</Button>
        </p>}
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
        {canvas && !revisiting && stepFlow(canvas, session.focus_index, index => { void act("focus", undefined, index); }, locked || assessing || remediating, t, text(concept.label))}
        {displayedComposableCanvas && !revisiting && <TeachingPrimitives canvas={displayedComposableCanvas} disabled={locked || assessing || remediating}
          onSlider={previewInteraction} onCommit={(id, value) => void interact(id, value)} revealed={revealStep} heading={text(concept.label)} />}
        {displayedComposableCanvas && !revisiting && !remediating && lastStep > 0 && <div className={styles.revealBar} data-testid="board-reveal">
          <span role="status">{t("Board step", "خطوة السبورة")} {revealStep + 1} / {lastStep + 1}</span>
          {revealStep < lastStep && <>
            <Button size="sm" variant="outline" disabled={locked || assessing} onClick={() => void act("reveal")}>{t("Reveal next step", "اكشف الخطوة التالية")}</Button>
            <Button size="sm" variant="ghost" disabled={locked || assessing} onClick={() => void act("reveal", undefined, lastStep)}>{t("Show the whole board", "اعرض السبورة كاملة")}</Button>
          </>}
          {revealStep > 0 && revealStep >= lastStep && <Button size="sm" variant="ghost" disabled={locked || assessing} onClick={() => void act("reveal", undefined, 0)}>{t("Replay from the first step", "أعد العرض من الخطوة الأولى")}</Button>}
        </div>}
        {shownTurn && <div className={styles.teacherNote} data-testid="teacher-segment"><h3 className="sr-only">{t("Teacher", "المدرّس")}</h3>
          <p className={styles.noteText} dir="auto">{shownTurn.text}</p>
          <p className={styles.noteMeta}>
            {shownTurn.strategy && <span>{t("Approach", "الأسلوب")}: {t(...STRATEGY_LABELS[shownTurn.strategy])}
              {shownTurn.next_action && <> · {t("Next", "التالي")}: {t(...ACTION_LABELS[shownTurn.next_action])}</>}</span>}
            {!!shownTurn.citations?.length && <span>{t("Course sources", "مصادر المقرر")}: {shownTurn.citations.join(", ")}</span>}
          </p></div>}
        {session.pending_question && !revisiting && <p className={styles.stickyQuestion}>
          <span className={styles.stickyLabel}>{t("Open teaching question", "سؤال التدريس المفتوح")}<span className="sr-only">: </span></span>
          <bdi className={styles.stickyText}>{session.pending_question}</bdi></p>}
        {labs.length > 0 && !revisiting && !assessing && !remediating && <div className="space-y-3" data-testid="teaching-labs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{t("Labs from your instructor", "مختبرات من مدرّس المقرر")}</span>
            {labs.map(id => <Button key={id} size="sm" variant={openLab === id ? "default" : "outline"} aria-pressed={openLab === id}
              onClick={() => { if (openLab !== id) { onActivity?.("lab"); reportLab(session.id, id, "opened"); } setOpenLab(openLab === id ? null : id); }}>{id === "function-derivative" ? t("Function and derivative explorer", "مستكشف الدالة والمشتقة") : t("Activation and gradient-step lab", "مختبر التنشيط وخطوة التدرّج")}</Button>)}
          </div>
          {openLab && labs.includes(openLab) && <LabPanel key={openLab} id={openLab} disabled={busy || !!disabled}
            onUse={() => reportLab(session.id, openLab, "used")}
            onAsk={text => { reportLab(session.id, openLab, "asked"); void act("ask", text); }} />}
        </div>}
        {revisiting && shownTurn?.board && <div className="space-y-2" data-testid="segment-board">
          <p className="text-xs text-muted-foreground">{t("The board from this segment (read only).", "سبورة هذا الجزء (للقراءة فقط).")}</p>
          <TeachingPrimitives canvas={shownTurn.board} disabled onSlider={() => {}} onCommit={() => {}} heading={text(concept.label)} />
        </div>}
        {session.turns.length > 1 && <details className="rounded-xl border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("Teaching conversation", "محادثة التدريس")} · {session.turns.length}</summary>
          <ol className="mt-3 space-y-3">{session.turns.map((turn, index) => <li key={`${index}:${turn.kind}`} className="border-t pt-2">
            <strong>{turn.role === "student" ? t("You", "أنت") : turn.role === "teacher" ? t("Teacher", "المدرّس") : t("Status", "الحالة")}</strong>
            <p className="mt-1 whitespace-pre-line text-muted-foreground">{turn.role === "system" && statusText(turn) ? t(...statusText(turn)!) : turn.text}</p>
          </li>)}</ol>
        </details>}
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
        {teacherTurns.length > 0 && !revisiting && !assessing && !remediating && !checkpoint && <>
          {state === "completed" && <p role="status" className="text-sm text-muted-foreground">{t("You finished this teaching session. You can continue or ask a question at any time.", "أنهيت جلسة التدريس هذه. يمكنك المتابعة أو طرح سؤال في أي وقت.")}</p>}
          <form className={styles.answerPaper} onSubmit={event => { event.preventDefault(); if (draft.trim()) void act(mode, draft.trim()); }}>
            <label htmlFor="teaching-response" className={styles.answerLabel}>{mode === "ask" ? (waiting ? t("Interrupt with a question", "قاطع بسؤال") : t("Ask the teacher", "اسأل المدرّس")) : t("Respond to the teaching question", "أجب عن سؤال التدريس")}</label>
            <textarea id="teaching-response" rows={2} maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy || !!disabled || (mode === "respond" && state === "completed")}
              placeholder={mode === "ask" ? t("Write your question here…", "اكتب سؤالك هنا…") : t("Write your answer here…", "اكتب إجابتك هنا…")} className={styles.answerInput} />
            <div className={styles.answerFoot}>
              <span>{mode === "ask" ? "" : t("Practice answer: it never changes your mastery.", "إجابة تدريبية لا تغيّر مستوى إتقانك.")}</span>
              {mode === "ask"
                ? <button type="submit" className={styles.answerSend} disabled={busy || !!disabled || !draft.trim()}><PenLine aria-hidden="true" />{t("Ask", "اسأل")}</button>
                : <button type="submit" className={styles.answerSend} aria-label={t("Send informal response", "أرسل إجابة غير رسمية")} disabled={busy || !!disabled || !draft.trim() || waiting || state === "completed"}><PenLine aria-hidden="true" />{t("Send", "أرسل")}</button>}
            </div>
          </form>
          {session.check_recommended && <div className={styles.checkLine}>
            <span>{t("Ready to check your understanding? Informal answers never count.", "هل أنت مستعد لاختبار فهمك؟ الإجابات غير الرسمية لا تُحتسب.")}</span>
            <button type="button" onClick={onCheck}>{t("Open understanding check", "افتح اختبار الفهم")}</button>
          </div>}
          <div className={styles.dock} role="group" aria-label={t("Teacher actions", "إجراءات المدرّس")}>
            <button type="button" data-primary disabled={locked} aria-label={t("Next teaching segment", "التالي: جزء التدريس التالي")} onClick={() => void act("continue")}><ArrowRight aria-hidden="true" />{t("Next", "التالي")}</button>
            <button type="button" aria-pressed={mode === "ask"} disabled={busy || !!disabled} aria-label={t("Ask: interrupt with a question", "اسأل: قاطع بسؤال")} onClick={() => { setInputMode("ask"); }}><MessageCircleQuestion aria-hidden="true" />{t("Ask", "اسأل")}</button>
            {interrupted && <button type="button" disabled={locked} aria-label={t("Back: return to objective", "عودة: العودة إلى الهدف")} onClick={() => void act("return")}><Undo2 aria-hidden="true" />{t("Back", "عودة")}</button>}
            <button type="button" disabled={locked} aria-label={t("Test me: graded checkpoint", "اختبرني: سؤال تحقق محسوب")} onClick={() => { onActivity?.("checkpoint"); void act("checkpoint"); }}><ClipboardCheck aria-hidden="true" />{t("Test me", "اختبرني")}</button>
            {state !== "completed" && <button type="button" disabled={locked} aria-label={t("Finish this session", "إنهاء الجلسة")} onClick={() => void act("complete")}><Flag aria-hidden="true" />{t("Finish", "إنهاء")}</button>}
          </div>
        </>}
      </>}
    </div>
  </Card>;
}
