"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { ListTree, MessageSquare } from "lucide-react";
import { selectAppearance, useAppearance } from "@/components/layout/appearance";
import { api } from "@/services/api-client";
import { nextClientSequence } from "@/services/practice-session";
import type { ConceptState, DiagnosisEpisode, LearningReadiness, StructureNode, SubConcept, TutorDetail, TutorStyle, WarningDecision } from "@/services/api-types";
import { DiagnosisPanel } from "./diagnosis-panel";
import type { Remote } from "./assist-panel";
import { useOnline } from "./browser-state";
import { preferredStyle } from "./explanation";
import { LiveTeacher } from "./live-teacher";
import { LectureDocument } from "./lecture-document";
import { buildLearningSteps, foundationConcepts, learningGroups, teachingHref, type LearningRoadmapGroup, type LearningStep, type LearningStepPhase } from "./learning-steps";
import styles from "./learning-page.module.css";
import { LessonChat } from "./lesson-chat";
import { OfflineNotice, PanelStatus } from "./panel-status";
import { PracticeCard } from "./practice-card";
import { explanationDefaults } from "./preference-defaults";
import { SessionSummaryPanel } from "./session-summary";
import { UI, reasonText } from "./strings";
import { FOCUS_CLOSED, openPanels, togglePanel, useStudioLayout, type FocusPanels, type StudioPanel } from "./studio-layout";
import { StylePicker } from "./tutor-shared";
import { ApiFeedback, useLearningSession as useLiveSession } from "./session";

/** Loads one backend read per key. Only a refresh in flight retains the last successful result. */
function useRemote<T>(key: string | null, version: number, load: () => Promise<T>): Remote<T> {
  const [retry, setRetry] = useState(0);
  const id = key === null ? null : `${key}#${version}#${retry}`;
  const [state, setState] = useState<{ id: string | null; key: string | null; data: T | null; error: unknown }>({ id: null, key: null, data: null, error: null });
  const fetchData = useEffectEvent(load);
  useEffect(() => {
    if (id === null) return;
    let active = true;
    fetchData().then(data => { if (active) setState({ id, key, data, error: null }); })
      .catch(error => { if (active) setState({ id, key, data: null, error }); });
    return () => { active = false; };
  }, [id, key]);
  const current = state.key === key;
  return { data: current ? state.data : null, error: current && state.id === id ? state.error : null, loading: id !== null && state.id !== id, retry: () => setRetry(n => n + 1) };
}

/** One occurrence of a concept: a shared sub-concept has one entry per top-level `parent`, all for the same concept. */
type Entry = { node: StructureNode | SubConcept; parent?: StructureNode; lecture?: string };
/** A durable prerequisite check (Phase 5 episode) for `target`, the original goal; `parent` for a second-level check. */
type Check = { releaseId: string; target: ConceptState; prerequisite: ConceptState; episode: DiagnosisEpisode; parent?: Check };
const asCheck = (releaseId: string, episode: DiagnosisEpisode, parent?: Check): Check => ({ releaseId, target: episode.target, prerequisite: episode.prerequisite, episode, parent });

export type LectureRef = { key: string; title: string; session_type?: string };

export function LearningPage({ courseId, conceptId, objectiveId, viaId, lecture }: { courseId: string; conceptId?: string; objectiveId?: string; viaId?: string; lecture?: LectureRef | null }) {
  return <CourseLearningPage key={courseId} courseId={courseId} conceptId={conceptId} objectiveId={objectiveId} viaId={viaId} lecture={lecture ?? null} />;
}

function CourseLearningPage({ courseId, conceptId, objectiveId, viaId, lecture }: { courseId: string; conceptId?: string; objectiveId?: string; viaId?: string; lecture: LectureRef | null }) {
  const { me, t, tp, text, language } = useLiveSession();
  const online = useOnline();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const appearance = useAppearance();
  const styleId = useId();
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(conceptId ?? null);
  const [selectedVia, setSelectedVia] = useState<string | null>(viaId ?? null);
  const [activePhase, setActivePhase] = useState<LearningStepPhase>(() => search.get("learning_step") === "check" ? "understanding-check" : "explanation");
  const [activeCheck, setCheck] = useState<Check | null>(null);
  const [showSummary, setShowSummary] = useState(() => search.get("view") === "summary");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [panel, setPanel] = useState<"roadmap" | "learning" | "support">("learning");
  const [tab, setTab] = useState<"chat" | "content">("chat");
  const [settings, setSettings] = useState(false);
  // Studio shell: collapsed side panels are saved per learner in this browser; Focus Mode is temporary.
  const { saved: layout, save: saveLayout } = useStudioLayout(me.id);
  const [focus, setFocus] = useState(false);
  const [inFocus, setInFocus] = useState<FocusPanels>(FOCUS_CLOSED);
  const open = openPanels(layout, focus, inFocus);
  function toggle(target: StudioPanel) {
    const next = togglePanel(layout, focus, inFocus, target);
    if (next.saved !== layout) saveLayout(next.saved);
    setInFocus(next.inFocus);
  }
  function setFocusMode(on: boolean) { setFocus(on); setInFocus(FOCUS_CLOSED); }
  // Escape leaves Focus Mode (it first closes the Personalize panel when that is open).
  useEffect(() => {
    if (!focus) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (settings) setSettings(false); else { setFocus(false); setInFocus(FOCUS_CLOSED); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, settings]);
  const presentation = me.preferences?.presentation;
  // Saved preferences give the defaults; a Personalize choice overrides them for this lesson only (null = default).
  const saved = useRemote("onboarding-preferences", 0, () => api.onboarding());
  const defaults = explanationDefaults(saved.data?.draft);
  // Phase 7: a value the learner chose repeatedly becomes the default (unless turned off or locked in Settings).
  const personalization = useRemote("personalization", 0, () => api.personalization());
  const learned = personalization.data?.learned ?? {};
  const [styleOverride, setStyle] = useState<TutorStyle | null>(null);
  const [detailOverride, setDetail] = useState<TutorDetail | null>(null);
  const [languageOverride, setExplanationLanguage] = useState<"ar" | "en" | "" | null>(null);
  const style = styleOverride ?? learned.style ?? (presentation ? preferredStyle[presentation] : "default");
  const detail = detailOverride ?? learned.detail ?? defaults.detail;
  const explanationLanguage = languageOverride ?? learned.language ?? defaults.language;
  const learnedShown = (["style", "detail", "language"] as const).filter(key => learned[key] !== undefined
    && { style: styleOverride, detail: detailOverride, language: languageOverride }[key] === null);
  // Only explicit choices are counted (D-LS1); a failed count never blocks learning.
  // Phase 8 (B9): one event per explicit lesson preference change; kept only once the privacy review enabled it.
  const reportPreference = (preference: "style" | "detail" | "language", value: string) => {
    if (online) api.studioEvent(courseId, { event_type: "preference_changed", preference, value }, nextClientSequence()).catch(() => undefined);
  };
  const recordChoice = (signal: "style" | "detail" | "language" | "activity", value: string) => {
    if (online) api.recordChoice(signal, value).catch(() => undefined);
  };
  const [course, setCourse] = useState<{ code: string; title: string }>({ code: courseId, title: courseId });
  const shown = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    api.courses().then(page => { const found = page.items.find(c => c.id === courseId); if (active && found) setCourse({ code: found.code ?? found.id, title: found.title[language] }); }).catch(() => undefined);
    return () => { active = false; };
  }, [courseId, language]);

  const structure = useRemote("structure", refresh, () => api.structure(courseId));
  /** `index`: each concept once (its first occurrence); `occurrences`: every place a shared sub-concept appears. */
  const { index, occurrences } = useMemo(() => {
    const map = new Map<string, Entry>();
    const all = new Map<string, Entry[]>();
    if (!structure.data) return { index: map, occurrences: all };
    const add = (nodes: StructureNode[], title?: string) => nodes.forEach(node => {
      map.set(node.concept_id, { node, lecture: title });
      node.sub_concepts.forEach(sub => {
        const occurrence = { node: sub, parent: node, lecture: title };
        all.set(sub.concept_id, [...(all.get(sub.concept_id) ?? []), occurrence]);
        if (!map.has(sub.concept_id)) map.set(sub.concept_id, occurrence);
      });
    });
    structure.data.lectures.forEach(item => add(item.concepts, item.title));
    add(structure.data.unassigned);
    return { index: map, occurrences: all };
  }, [structure.data]);
  const fromObjective = objectiveId ? [...index.values()].find(item => item.node.objective_id === objectiveId)?.node.concept_id : undefined;
  const explicit = selectedId ?? fromObjective ?? null;
  // Without an explicit choice, open the concept the backend's next activity is about.
  const courseNext = useRemote(explicit || objectiveId ? null : "course-next", refresh, () => api.nextActivity(courseId));
  const firstId = index.keys().next().value ?? null;
  const currentId = explicit ?? (objectiveId ? null : courseNext.data?.original_target.concept_id ?? (courseNext.loading || courseNext.error ? null : firstId));
  const entry = currentId ? (selectedVia ? occurrences.get(currentId)?.find(e => e.parent?.concept_id === selectedVia) : undefined) ?? index.get(currentId) : undefined;
  const concept = entry?.node ?? null;

  const objective = concept?.objective_id ?? null;
  const releaseId = structure.data?.release_id;
  const objectiveKey = objective ? JSON.stringify([releaseId, objective]) : null;
  // Resume: an episode still open on the server for this goal is shown again after reload or navigation.
  const diagnosis = useRemote(objectiveKey ? `diagnosis:${objectiveKey}` : null, refresh, () => api.diagnosis(courseId, objective!));
  const resumed = releaseId && diagnosis.data?.active?.target.objective_id === objective ? asCheck(releaseId, diagnosis.data.active) : null;
  const check = (activeCheck?.releaseId === releaseId && activeCheck?.target.objective_id === objective ? activeCheck : null) ?? resumed;
  const readiness = useRemote(objectiveKey, refresh, () => api.learningReadiness(courseId, objective!));
  const gaps = readiness.data?.prerequisites.filter(p => p.warning_level) ?? [];
  const gapTarget = readiness.data?.remediation_target ?? gaps[0];
  // Prerequisite gaps are advice only: nothing is locked. The roadmap names the gap and offers a review.
  const advice = !!readiness.data && readiness.data.target.objective_id === objective && !!readiness.data.warning_level && !check && !!gapTarget;

  async function record(decision: WarningDecision, target: ConceptState, prerequisites: ConceptState[]) {
    for (const prerequisite of prerequisites) await api.prerequisiteWarning(courseId, { target_objective_id: target.objective_id, prerequisite_objective_id: prerequisite.objective_id, decision, client_sequence: nextClientSequence() });
  }
  const recordShown = useEffectEvent((data: LearningReadiness) => {
    const fresh = data.prerequisites.filter(p => p.warning_level && !shown.current.has(`${data.target.objective_id}|${p.objective_id}`));
    fresh.forEach(p => shown.current.add(`${data.target.objective_id}|${p.objective_id}`));
    // Telemetry only: a failed "shown" write never blocks learning.
    if (fresh.length) record("shown", data.target, fresh).catch(() => undefined);
  });
  useEffect(() => { if (advice && readiness.data && online) recordShown(readiness.data); }, [advice, readiness.data, online]);

  /** `via`: the top-level concept a shared sub-concept is opened under, so its parent-specific context is kept. */
  function select(id: string, via?: string, phase: LearningStepPhase = "explanation") {
    setSelectedId(id); setSelectedVia(via ?? null); setActivePhase(phase); setCheck(null); setActionError(null); setSettings(false); setPanel("learning"); setShowSummary(false);
    const params = new URLSearchParams(via ? { concept: id, via } : { concept: id });
    if (phase === "understanding-check") params.set("learning_step", "check");
    router.replace(`${pathname}?${params}`, { scroll: false });
  }
  async function reviewPrerequisite(data: LearningReadiness, prerequisite: ConceptState) {
    if (!releaseId) return;
    const remediation = data.recommended_action === "remediate";
    setActionBusy(true); setActionError(null);
    try {
      if (!remediation) await record("diagnostic_started", data.target, [prerequisite]);
      // The server returns the open episode for this prerequisite if there is one (resume), else starts it.
      const episode = await api.startDiagnosis(courseId, { target_objective_id: data.target.objective_id, prerequisite_objective_id: prerequisite.objective_id, trigger: "proactive" });
      setCheck(asCheck(releaseId, episode));
      setPanel("learning");
    } catch (e) { setActionError(e); } finally { setActionBusy(false); }
  }
  async function nestedCheck(parent: Check, prerequisite: ConceptState) {
    setActionBusy(true); setActionError(null);
    try {
      const episode = await api.startDiagnosis(courseId, { target_objective_id: parent.target.objective_id, prerequisite_objective_id: prerequisite.objective_id, trigger: "proactive", parent_id: parent.episode.id });
      setCheck(asCheck(parent.releaseId, episode, parent));
    } catch (e) { setActionError(e); } finally { setActionBusy(false); }
  }
  function updateEpisode(current: Check, episode: DiagnosisEpisode) {
    setCheck({ ...current, episode });
    setRefresh(n => n + 1);
  }

  // The roadmap: this lecture's concepts (all concepts when the page is not opened from a lecture).
  const groups = useMemo((): LearningRoadmapGroup[] => structure.data ? learningGroups(structure.data, lecture?.key) : [], [structure.data, lecture]);
  // Prerequisites from outside the course are listed apart from the steps (course view only).
  const foundations = useMemo(() => structure.data && !lecture ? foundationConcepts(structure.data) : [], [structure.data, lecture]);
  const steps = useMemo(() => buildLearningSteps(groups), [groups]);
  const atVia = entry?.parent?.concept_id;
  const at = steps.findIndex(step => step.concept.concept_id === currentId
    && (step.via ?? undefined) === (atVia ?? undefined) && step.phase === activePhase);
  const currentStep = steps[at] ?? null;
  const go = (offset: number) => { const step = steps[at + offset]; if (step) select(step.concept.concept_id, step.via, step.phase); };

  // Phase 6: save where the learner is in this session (navigation only, never evidence), so Home,
  // My Courses and the course page can offer Resume. A failed save never blocks learning.
  const placeKey = lecture && currentStep && online ? JSON.stringify([lecture.key, currentStep.concept.concept_id, currentStep.via ?? null, currentStep.phase]) : null;
  useEffect(() => {
    if (!placeKey || !lecture || !currentStep) return;
    api.saveLearningPosition(courseId, { lecture_key: lecture.key, concept_id: currentStep.concept.concept_id, via_concept_id: currentStep.via ?? null, step: currentStep.phase === "understanding-check" ? "understanding_check" : "explanation" }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placeKey identifies the place
  }, [placeKey, courseId]);
  const summary = useRemote(showSummary && lecture ? `summary:${lecture.key}` : null, refresh, () => api.sessionSummary(courseId, lecture!.key));
  function openSummary() {
    setShowSummary(true); setPanel("learning"); setSettings(false);
    const params = new URLSearchParams(search.toString()); params.set("view", "summary");
    router.replace(`${pathname}?${params}`, { scroll: false });
  }
  function closeSummary() {
    setShowSummary(false);
    const params = new URLSearchParams(search.toString()); params.delete("view");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }

  const practiceConcept = check?.prerequisite ?? concept;
  // A foundation concept opened directly is a prerequisite taught elsewhere: point there instead of explaining it.
  const foundation = !check && !entry?.parent && concept && "scope" in concept && concept.scope === "foundation" ? concept as StructureNode : null;
  const teaching = foundation ? teachingHref(foundation) : null;
  const prerequisites = entry && "prerequisite_ids" in entry.node ? entry.node.prerequisite_ids.map(id => index.get(id)?.node).filter(node => !!node) : [];
  const sub = entry?.parent ? entry.node as SubConcept : null;
  const otherParents = sub?.shared ? (sub.parent_ids ?? []).filter(id => id !== sub.parent_id).map(id => index.get(id)?.node).filter(node => !!node) : [];
  const name = concept?.label.en ?? lecture?.title ?? course.title;
  const lectureTitle = lecture?.title ?? entry?.lecture ?? course.title;
  const back = t("← My Courses", "→ مقرراتي");
  const panels = [["roadmap", t("Roadmap", "خريطة المحاضرة")], ["learning", t("Learning", "التعلّم")], ["support", t("Chat / Content", "المحادثة / المحتوى")]] as const;

  return <section className={styles.shell} aria-label={t("Lecture learning", "تعلّم المحاضرة")} data-testid="learning-workspace" data-focus={focus ? "on" : undefined}>
    {!online && <OfflineNotice />}
    <div className={styles.topline}>
      <Link href="/student/courses">{back}</Link>
      <span><bdi>{course.code}</bdi> / {lectureTitle}</span>
      <button type="button" className={styles.desktopOnly} aria-pressed={focus} aria-keyshortcuts={focus ? "Escape" : undefined} onClick={() => setFocusMode(!focus)} data-testid="focus-mode">{t("Focus Mode", "وضع التركيز")}</button>
      <button type="button" onClick={() => selectAppearance(appearance === "dark" ? "light" : "dark")}>{appearance === "dark" ? t("Light theme", "المظهر الفاتح") : t("Midnight theme", "المظهر الداكن")}</button>
    </div>
    <div className={styles.mobileNav} aria-label={t("Learning panels", "لوحات التعلّم")}>
      {panels.map(([id, label]) => <button key={id} type="button" aria-current={panel === id ? "page" : undefined} onClick={() => setPanel(id)}>{label}</button>)}
    </div>
    {focus && <p className={styles.focusNote} role="status">{t("Focus Mode: the roadmap and chat are hidden. Open either from the side, or press Escape to leave.", "وضع التركيز: الخريطة والمحادثة مخفيتان. افتح أيّاً منهما من الجانب، أو اضغط Escape للخروج.")}</p>}
    <div className={styles.columns} data-panel={panel} data-roadmap={open.roadmap ? "open" : "collapsed"} data-support={open.support ? "open" : "collapsed"}>
      <nav className={styles.roadmap} aria-label={t("Lecture roadmap", "خريطة المحاضرة")}>
        <button type="button" className={styles.rail} onClick={() => toggle("roadmap")} aria-label={t("Show roadmap", "إظهار خريطة المحاضرة")} title={t("Show roadmap", "إظهار خريطة المحاضرة")} data-testid="show-roadmap"><ListTree size={18} aria-hidden="true" /></button>
        <div className={styles.panelBody}>
        <button type="button" className={styles.panelToggle} onClick={() => toggle("roadmap")} data-testid="hide-roadmap">{t("Hide roadmap", "إخفاء الخريطة")}</button>
        <small>{lecture ? lecture.session_type === "lab" ? t("Lab", "معمل") : lecture.session_type === "tutorial" ? t("Tutorial", "جلسة تعليمية") : t("Lecture", "محاضرة") : t("Course", "مقرر")}</small>
        <h2>{lectureTitle}</h2>
        <progress aria-label={t("Learning position", "موضع التعلم")} max={steps.length || 1} value={at >= 0 ? at + 1 : 0} />
        <p className={styles.progress}>{t(`Step ${Math.max(at + 1, 0)} of ${steps.length} · position, not completion`, `الخطوة ${Math.max(at + 1, 0)} من ${steps.length} · الموضع وليس الإكمال`)}</p>
        {structure.loading && !structure.data && <p className={styles.progress} role="status">{t("Loading the lecture…", "جارٍ تحميل المحاضرة…")}</p>}
        {groups.map(({ key, node }) => {
          const nodeSteps = steps.filter(step => step.groupKey === key);
          const item = (step: LearningStep, label: string) => {
            const current = currentStep?.key === step.key;
            return <li key={step.key}><button type="button" aria-current={current ? "step" : undefined} onClick={() => select(step.concept.concept_id, step.via, step.phase)}>
              <span aria-hidden="true">{current ? "●" : "○"}</span><span>{label}</span>
            </button></li>;
          };
          const parentExplanation = nodeSteps.find(step => !step.via && step.phase === "explanation");
          const parentCheck = nodeSteps.find(step => !step.via && step.phase === "understanding-check");
          const children = [...new Map(node.sub_concepts.map(sub => [sub.concept_id, sub])).values()];
          return <details key={key} open className={styles.roadmapGroup}>
            <summary><bdi dir="ltr">{node.label.en}</bdi>{node.evidence_band === "mastered" && <span className={styles.mastered}>{t("Mastered", "متقن")}</span>}</summary>
            <ol>
              {parentExplanation && item(parentExplanation, t("Explanation", "الشرح"))}
              {children.map(sub => {
                const childSteps = nodeSteps.filter(step => step.via === node.concept_id && step.concept.concept_id === sub.concept_id);
                return <li key={`${key}:sub:${sub.concept_id}`} className={styles.roadmapSubgroup}>
                  <span className={styles.roadmapConcept}><bdi dir="ltr">{sub.label.en}</bdi>{sub.evidence_band === "mastered" && <span className={styles.mastered}>{t("Mastered", "متقن")}</span>}</span>
                  <ol>{childSteps.map(step => item(step, step.phase === "explanation" ? t("Explanation", "الشرح") : t("Understanding check", "اختبار الفهم")))}</ol>
                </li>;
              })}
              {parentCheck && item(parentCheck, children.length ? t("Whole-concept understanding check", "اختبار فهم المفهوم بالكامل") : t("Understanding check", "اختبار الفهم"))}
            </ol>
          </details>;
        })}
        {!!foundations.length && <details open className={styles.roadmapGroup} data-testid="foundation-prerequisites">
          <summary>{t("Prerequisites from other courses", "متطلبات سابقة من خارج المقرر")}</summary>
          <ol>{foundations.map(node => <li key={`foundation:${node.concept_id}`}>
            <button type="button" aria-current={foundation?.concept_id === node.concept_id ? "step" : undefined} onClick={() => select(node.concept_id)}>
              <span aria-hidden="true">↗</span><span><bdi dir="ltr">{node.label.en}</bdi>{node.taught_in && <> · {text(node.taught_in.title)}</>}</span>
            </button>
          </li>)}</ol>
        </details>}
        {lecture && <div className={styles.actions}><button type="button" className={styles.summaryLink} aria-pressed={showSummary} onClick={openSummary} data-testid="open-session-summary">{t("Session summary", "ملخص الجلسة")}</button></div>}
        {advice && gapTarget && <p className={styles.warning}>{t("Review the prerequisite", "راجع المتطلب السابق")}: <bdi dir="ltr">{gapTarget.label.en}</bdi></p>}
        </div>
      </nav>

      <div className={styles.learning}>
        <div className={styles.learningBar}>
          <span className="sr-only">{t("Learning", "التعلّم")} / {name}</span>
          <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)}>{t("Personalize", "تخصيص")}</button>
        </div>
        {settings && <div className={styles.popover} role="dialog" aria-label={t("Personalize", "تخصيص")}>
          <h2>{t("Personalize", "تخصيص")}</h2>
          <p>{t("Choose how explanations are presented.", "اختر طريقة عرض الشرح.")}</p>
          <StylePicker id={styleId} value={style} onChange={value => { setStyle(value); reportPreference("style", value); if (value !== "default") recordChoice("style", value); }} tp={tp} />
          <label>{t("Level of detail", "مستوى التفصيل")}
            <select value={detail} onChange={event => { setDetail(event.target.value as TutorDetail); reportPreference("detail", event.target.value); recordChoice("detail", event.target.value); }} data-testid="personalize-detail">
              <option value="brief">{t("Brief", "موجز")}</option>
              <option value="standard">{t("Standard", "متوسط")}</option>
              <option value="detailed">{t("Detailed", "مفصّل")}</option>
            </select>
          </label>
          <label>{t("Explanation language", "لغة الشرح")}
            <select value={explanationLanguage} onChange={event => { setExplanationLanguage(event.target.value as "ar" | "en" | ""); if (event.target.value) { reportPreference("language", event.target.value); recordChoice("language", event.target.value); } }} data-testid="personalize-language">
              <option value="">{t("Same as the interface", "مثل لغة الواجهة")}</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </label>
          {learnedShown.length > 0 && <p data-testid="personalize-learned">{t("Some defaults here were learned from choices you made often. You can turn this off or lock your own answers in Settings.", "بعض الإعدادات الافتراضية هنا تعلّمها نوتش من اختيارات كررتها. يمكنك إيقاف ذلك أو تثبيت إجاباتك في الإعدادات.")}</p>}
          <button type="button" disabled={styleOverride === null && detailOverride === null && languageOverride === null} onClick={() => { setStyle(null); setDetail(null); setExplanationLanguage(null); }}>{t("Return to default", "العودة إلى الافتراضي")}</button>
          <button type="button" onClick={() => setSettings(false)}>{t("Close", "إغلاق")}</button>
        </div>}
        <div className={styles.lesson}>
          {showSummary && lecture ? <SessionSummaryPanel summary={summary} t={t} text={text} onClose={closeSummary}
            onOpen={(id, phase) => select(id, undefined, phase)} /> : !concept ? <>
            <h1>{lectureTitle}</h1>
            <PanelStatus loading={structure.loading || courseNext.loading} error={structure.error ?? courseNext.error} onRetry={structure.error ? structure.retry : courseNext.retry} empty={!!structure.data}
              emptyText={index.size ? tp(UI.chooseConcept) : t("No learning concepts are available here yet.", "لا توجد مفاهيم تعلم متاحة هنا بعد.")} />
          </> : <>
            <p className={styles.eyebrow}><bdi>{course.code}</bdi>{at >= 0 && <> · {t(`Step ${at + 1} of ${steps.length}`, `الخطوة ${at + 1} من ${steps.length}`)}</>}</p>
            <h1 id="concept-title">{name}</h1>
            <p className={styles.lead}>
              {entry?.parent ? <>{t("Part of", "جزء من")} <button type="button" onClick={() => select(entry.parent!.concept_id)}><bdi dir="ltr">{entry.parent.label.en}</bdi></button>{otherParents.length ? <> · {tp(UI.alsoPartOf)}: {otherParents.map((parent, i) => <span key={parent.concept_id}>{i > 0 && ", "}<button type="button" onClick={() => select(parent.concept_id)}><bdi dir="ltr">{parent.label.en}</bdi></button></span>)}</> : null}</>
                : prerequisites.length ? <>{t("Builds on", "يعتمد على")} {prerequisites.map((node, i) => <span key={node.concept_id}>{i > 0 && ", "}<button type="button" onClick={() => select(node.concept_id)}><bdi dir="ltr">{node.label.en}</bdi></button></span>)}</>
                  : t("Start with the core idea of this concept.", "ابدأ بالفكرة الأساسية لهذا المفهوم.")}
            </p>

            <ApiFeedback error={actionError} t={t} />
            {advice && readiness.data && gapTarget && <div className={styles.notice} role="note">
              {reasonText(readiness.data.reason_code, readiness.data.reason, language)}
              <div className={styles.actions}><button type="button" disabled={actionBusy || !online} onClick={() => { void reviewPrerequisite(readiness.data!, gapTarget); }}>{t("Review prerequisite", "راجع المتطلب السابق")}</button></div>
            </div>}
            {check && <DiagnosisPanel courseId={courseId} episode={check.episode} disabled={!online || actionBusy}
              onEpisode={episode => updateEpisode(check, episode)}
              onReturn={() => {
                setCheck(check.parent ?? null); setRefresh(n => n + 1);
                // A check started from the teacher ends back in the teacher, at the step the learner left.
                if (check.episode.trigger === "reactive" && !check.parent) setActivePhase("explanation");
              }}
              onNested={prerequisite => { void nestedCheck(check, prerequisite); }}
              onPractise={() => setActivePhase("understanding-check")} />}

            {foundation ? <div className={styles.notice} role="note" data-testid="foundation-concept">
              <p>{foundation.taught_in
                ? t(`This is a prerequisite taught in ${foundation.taught_in.title.en}. This course builds on it, so learn and practise it there.`, `هذا متطلب سابق يُدرَّس في مقرر ${foundation.taught_in.title.ar}. يبني هذا المقرر عليه، فتعلّمه وتدرّب عليه هناك.`)
                : t("This is a prerequisite this course assumes you already know. It is not taught in this course's lectures.", "هذا متطلب سابق يفترض المقرر أنك تعرفه، ولا يُشرح في محاضرات هذا المقرر.")}</p>
              {teaching && <div className={styles.actions}><Link className={styles.primary} href={teaching}>{t(`Open it in ${foundation.taught_in!.title.en}`, `افتحه في مقرر ${foundation.taught_in!.title.ar}`)}</Link></div>}
            </div> : <>
            <div hidden={activePhase !== "explanation"} data-testid="learning-explanation">
              {practiceConcept && <LiveTeacher key={`teach:${releaseId}:${practiceConcept.objective_id}`} courseId={courseId} concept={practiceConcept} disabled={!online} style={style} detail={detail} explanationLanguage={explanationLanguage || undefined} onCheck={() => { recordChoice("activity", "understanding_check"); setActivePhase("understanding-check"); }} onAnswered={() => setRefresh(n => n + 1)}
                onActivity={value => recordChoice("activity", value)}
                onDetour={() => { setCheck(null); setRefresh(n => n + 1); }} refresh={refresh} />}
            </div>
            <section hidden={activePhase !== "understanding-check"} className={styles.check} aria-labelledby="practice-title" data-testid="learning-understanding-check">
              <h2 id="practice-title">{t("Understanding check", "اختبار الفهم")}{check && <> · <bdi dir="ltr">{check.prerequisite.label.en}</bdi></>}</h2>
              {practiceConcept && (check && check.episode.stage !== "closed"
                ? <PracticeCard key={`episode:${check.episode.id}:${check.episode.stage}`} courseId={courseId} objectiveId={practiceConcept.objective_id} disabled={!online} episodeId={check.episode.id} onAnswered={() => setRefresh(n => n + 1)} />
                : <PracticeCard key={`practice:${releaseId}:${practiceConcept.objective_id}`} courseId={courseId} objectiveId={practiceConcept.objective_id} disabled={!online} onAnswered={() => setRefresh(n => n + 1)} />)}
            </section>
            </>}

            <div className={styles.bottomNav}>
              <button type="button" disabled={at <= 0} onClick={() => go(-1)}>{t("← Previous", "→ السابق")}</button>
              <span>{activePhase === "explanation" ? t("Explanation", "الشرح") : t("Understanding check", "اختبار الفهم")}</span>
              {lecture && at >= 0 && at === steps.length - 1
                ? <button type="button" onClick={openSummary}>{t("Session summary →", "ملخص الجلسة ←")}</button>
                : <button type="button" disabled={at < 0 || at >= steps.length - 1} onClick={() => go(1)}>{t("Continue →", "متابعة ←")}</button>}
            </div>
          </>}
        </div>
      </div>

      <aside className={styles.support} aria-label={t("Learning support", "دعم التعلّم")}>
        <button type="button" className={styles.rail} onClick={() => toggle("support")} aria-label={t("Show chat and content", "إظهار المحادثة والمحتوى")} title={t("Show chat and content", "إظهار المحادثة والمحتوى")} data-testid="show-support"><MessageSquare size={18} aria-hidden="true" /></button>
        <div className={styles.panelBody}>
        <div className={styles.supportHead}>
          <div className={styles.tabs} role="tablist">
            <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>{t("Chat", "المحادثة")}</button>
            <button type="button" role="tab" aria-selected={tab === "content"} onClick={() => setTab("content")}>{t("Content", "المحتوى")}</button>
          </div>
          <button type="button" className={styles.panelToggle} onClick={() => toggle("support")} data-testid="hide-support">{t("Hide", "إخفاء")}</button>
        </div>
        {tab === "chat"
          ? <LessonChat key={practiceConcept?.objective_id ?? "none"} courseId={courseId} concept={practiceConcept} disabled={!online} />
          : lecture
            ? <LectureDocument url={`/api/v1/courses/${encodeURIComponent(courseId)}/lectures/${encodeURIComponent(lecture.key)}/document`} title={lecture.title} />
            : <div className={styles.content}><p>{t("Open a lecture from the Lectures tab to read its file here.", "افتح محاضرة من تبويب المحاضرات لقراءة ملفها هنا.")}</p></div>}
        </div>
      </aside>
    </div>
  </section>;
}
