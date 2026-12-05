"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Link2, ListTree, PanelRight, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api } from "@/services/api-client";
import { nextClientSequence } from "@/services/practice-session";
import type { ConceptState, LearningReadiness, NextActivity, StructureNode, SubConcept, WarningDecision } from "@/services/api-types";
import { AssistPanel, BandBadge, WarningBadge, type Remote } from "./assist-panel";
import { useOnline } from "./browser-state";
import { ConceptExplanation } from "./explanation";
import { LearningNav, structureProgress } from "./learning-nav";
import { OfflineNotice, PanelStatus } from "./panel-status";
import { PracticeCard } from "./practice-card";
import { NODE_STATE, UI, reasonText } from "./strings";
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
/** A prerequisite check or remediation the learner started for `target` (the original goal). */
type Check = { releaseId: string; target: ConceptState; prerequisite: ConceptState; remediation: boolean };

export function LearningPage({ courseId, conceptId, objectiveId, viaId }: { courseId: string; conceptId?: string; objectiveId?: string; viaId?: string }) {
  return <CourseLearningPage key={courseId} courseId={courseId} conceptId={conceptId} objectiveId={objectiveId} viaId={viaId} />;
}

function CourseLearningPage({ courseId, conceptId, objectiveId, viaId }: { courseId: string; conceptId?: string; objectiveId?: string; viaId?: string }) {
  const { t, tp, text, language } = useLiveSession();
  const online = useOnline();
  const router = useRouter();
  const pathname = usePathname();
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(conceptId ?? null);
  const [selectedVia, setSelectedVia] = useState<string | null>(viaId ?? null);
  const [activeCheck, setCheck] = useState<Check | null>(null);
  const [overridden, setOverridden] = useState<string[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [drawer, setDrawer] = useState<"nav" | "assist" | null>(null);
  const [courseTitle, setCourseTitle] = useState(courseId);
  const shown = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    api.courses().then(page => { const course = page.items.find(c => c.id === courseId); if (active && course) setCourseTitle(`${course.code ? `${course.code} · ` : ""}${course.title[language]}`); }).catch(() => undefined);
    return () => { active = false; };
  }, [courseId, language]);

  const structure = useRemote("structure", refresh, () => api.structure(courseId));
  /** `index`: each concept once (its first occurrence); `occurrences`: every place a shared sub-concept appears. */
  const { index, occurrences } = useMemo(() => {
    const map = new Map<string, Entry>();
    const all = new Map<string, Entry[]>();
    if (!structure.data) return { index: map, occurrences: all };
    const add = (nodes: StructureNode[], lecture?: string) => nodes.forEach(node => {
      map.set(node.concept_id, { node, lecture });
      node.sub_concepts.forEach(sub => {
        const occurrence = { node: sub, parent: node, lecture };
        all.set(sub.concept_id, [...(all.get(sub.concept_id) ?? []), occurrence]);
        if (!map.has(sub.concept_id)) map.set(sub.concept_id, occurrence);
      });
    });
    structure.data.lectures.forEach(lecture => add(lecture.concepts, lecture.title));
    add(structure.data.unassigned);
    return { index: map, occurrences: all };
  }, [structure.data]);
  const fromObjective = objectiveId ? [...index.values()].find(entry => entry.node.objective_id === objectiveId)?.node.concept_id : undefined;
  const explicit = selectedId ?? fromObjective ?? null;
  // Without an explicit choice, open the concept the backend's next activity is about.
  const courseNext = useRemote(explicit || objectiveId ? null : "course-next", refresh, () => api.nextActivity(courseId));
  const firstId = index.keys().next().value ?? null;
  const currentId = explicit ?? (objectiveId ? null : courseNext.data?.original_target.concept_id ?? (courseNext.loading || courseNext.error ? null : firstId));
  const entry = currentId ? (selectedVia ? occurrences.get(currentId)?.find(e => e.parent?.concept_id === selectedVia) : undefined) ?? index.get(currentId) : undefined;
  const concept = entry?.node ?? null;

  const objective = concept?.objective_id ?? null;
  const releaseId = structure.data?.release_id;
  const check = activeCheck?.releaseId === releaseId && activeCheck?.target.objective_id === objective ? activeCheck : null;
  const objectiveKey = objective ? JSON.stringify([releaseId, objective]) : null;
  const readiness = useRemote(objectiveKey, refresh, () => api.learningReadiness(courseId, objective!));
  const next = useRemote(objectiveKey, refresh, () => api.nextActivity(courseId, objective!));

  const gaps = readiness.data?.prerequisites.filter(p => p.warning_level) ?? [];
  const warningVisible = !!readiness.data && readiness.data.target.objective_id === objective && !!readiness.data.warning_level && !check && !overridden.includes(objective ?? "");

  async function record(decision: WarningDecision, target: ConceptState, prerequisites: ConceptState[]) {
    for (const prerequisite of prerequisites) await api.prerequisiteWarning(courseId, { target_objective_id: target.objective_id, prerequisite_objective_id: prerequisite.objective_id, decision, client_sequence: nextClientSequence() });
  }
  const recordShown = useEffectEvent((data: LearningReadiness) => {
    const fresh = data.prerequisites.filter(p => p.warning_level && !shown.current.has(`${data.target.objective_id}|${p.objective_id}`));
    fresh.forEach(p => shown.current.add(`${data.target.objective_id}|${p.objective_id}`));
    // Telemetry only: a failed "shown" write never blocks learning.
    if (fresh.length) record("shown", data.target, fresh).catch(() => undefined);
  });
  useEffect(() => { if (warningVisible && readiness.data && online) recordShown(readiness.data); }, [warningVisible, readiness.data, online]);

  /** `via`: the top-level concept a shared sub-concept is opened under, so its parent-specific context is kept. */
  function select(id: string, via?: string) {
    setSelectedId(id); setSelectedVia(via ?? null); setCheck(null); setActionError(null); setDrawer(null);
    router.replace(`${pathname}?${new URLSearchParams(via ? { concept: id, via } : { concept: id })}`, { scroll: false });
  }
  async function startCheck(target: ConceptState, prerequisite: ConceptState, remediation: boolean) {
    if (!releaseId) return;
    setActionBusy(true); setActionError(null);
    try {
      if (!remediation) await record("diagnostic_started", target, [prerequisite]);
      setCheck({ releaseId, target, prerequisite, remediation });
    } catch (e) { setActionError(e); } finally { setActionBusy(false); }
  }
  async function continueAnyway(data: LearningReadiness) {
    setActionBusy(true); setActionError(null);
    // Override is always possible (D43): the event is best effort.
    await record("overridden", data.target, gaps).catch(() => undefined);
    setOverridden(current => [...current, data.target.objective_id]);
    setActionBusy(false);
  }
  async function followNext(activity: NextActivity) {
    const target = activity.original_target;
    if (activity.activity === "practice" || activity.activity === "explanation") {
      if (activity.concept_id !== currentId) select(activity.concept_id);
      if (activity.activity === "explanation") document.getElementById("explanation-title")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    const prerequisite = index.get(activity.concept_id)?.node ??
      readiness.data?.prerequisites.find(node => node.objective_id === activity.objective_id);
    if (!prerequisite) return;
    if (target.concept_id !== currentId) select(target.concept_id);
    setDrawer(null);
    await startCheck(target, prerequisite, activity.activity === "remediation");
  }

  const topLevel = useMemo(() => structure.data ? [...structure.data.lectures.flatMap(lecture => lecture.concepts), ...structure.data.unassigned] : [], [structure.data]);
  const routeId = entry?.parent?.concept_id ?? currentId;
  const position = routeId ? topLevel.findIndex(node => node.concept_id === routeId) : -1;
  const unlocks = routeId ? topLevel.filter(node => node.prerequisite_ids.includes(routeId)).map(node => node.label) : [];
  const practiceConcept = check?.prerequisite ?? concept;
  const progress = structure.data ? structureProgress(structure.data) : null;
  const nav = <LearningNav courseTitle={courseTitle} structure={structure.data} loading={structure.loading} error={structure.error} onRetry={structure.retry} selectedId={currentId} selectedVia={entry?.parent?.concept_id ?? null} onSelect={select} />;
  const assist = <AssistPanel courseId={courseId} concept={concept} readiness={readiness} next={next} progress={progress} progressLoading={structure.loading} onFollowNext={activity => { void followNext(activity); }} offline={!online} unlocks={unlocks} />;
  const contextualTutor = practiceConcept && <ConceptExplanation
    key={`tutor:${releaseId}:${practiceConcept.objective_id}`}
    courseId={courseId}
    concept={practiceConcept}
    disabled={!online}
    contextual
  />;
  const prerequisites = entry && "prerequisite_ids" in entry.node ? entry.node.prerequisite_ids.map(id => index.get(id)?.node).filter(node => !!node) : [];
  /** A shared sub-concept's other direct parents: same concept, reachable from here without relearning it. */
  const sub = entry?.parent ? entry.node as SubConcept : null;
  const directParent = sub?.parent_id && sub.parent_id !== entry?.parent?.concept_id ? index.get(sub.parent_id)?.node : undefined;
  const otherParents = sub?.shared ? (sub.parent_ids ?? []).filter(id => id !== sub.parent_id).map(id => index.get(id)?.node).filter(node => !!node) : [];

  return <div className="space-y-4">
    {!online && <OfflineNotice />}
    <div className="flex flex-wrap gap-2 xl:hidden">
      <Sheet open={drawer === "nav"} onOpenChange={open => setDrawer(open ? "nav" : null)}>
        <SheetTrigger asChild><Button variant="outline" size="sm"><ListTree aria-hidden="true" />{t("Course navigation", "التنقل في المقرر")}</Button></SheetTrigger>
        <SheetContent side="start" dir={language === "ar" ? "rtl" : "ltr"} closeLabel={t("Close", "إغلاق")} className="w-[min(90vw,340px)] overflow-y-auto bg-background p-4 pt-14 text-foreground">
          <SheetTitle className="sr-only">{t("Course navigation", "التنقل في المقرر")}</SheetTitle><SheetDescription className="sr-only">{courseTitle}</SheetDescription>
          {nav}
        </SheetContent>
      </Sheet>
      <Sheet open={drawer === "assist"} onOpenChange={open => setDrawer(open ? "assist" : null)}>
        <SheetTrigger asChild><Button variant="outline" size="sm"><PanelRight aria-hidden="true" />{t("Learning context", "سياق التعلّم")}</Button></SheetTrigger>
        <SheetContent side="end" dir={language === "ar" ? "rtl" : "ltr"} closeLabel={t("Close", "إغلاق")} className="w-[min(90vw,340px)] overflow-y-auto bg-background p-4 pt-14 text-foreground">
          <SheetTitle className="sr-only">{t("Learning context", "سياق التعلّم")}</SheetTitle><SheetDescription className="sr-only">{concept ? text(concept.label) : courseTitle}</SheetDescription>
          {contextualTutor}
          {assist}
        </SheetContent>
      </Sheet>
    </div>

    <div className="grid items-start gap-6 xl:grid-cols-[15rem_minmax(0,1fr)_17rem]">
      <div className="hidden xl:block">{nav}</div>

      <section aria-labelledby="concept-title" className="min-w-0 space-y-5" data-testid="learning-workspace">
        {!concept ? <>
          <h2 id="concept-title" className="text-2xl font-semibold tracking-tight">{courseTitle}</h2>
          <PanelStatus loading={structure.loading || courseNext.loading} error={structure.error ?? courseNext.error} onRetry={structure.error ? structure.retry : courseNext.retry} empty={!!structure.data}
            emptyText={index.size ? tp(UI.chooseConcept) : t("No learning concepts are available here yet.", "لا توجد مفاهيم تعلم متاحة هنا بعد.")} />
        </> : <>
          <header className="space-y-2">
            {position >= 0 && <p data-testid="route-position" className="text-base text-muted-foreground">{t("Step", "الخطوة")} <strong className="text-foreground">{position + 1}</strong> {t("of", "من")} {topLevel.length}
              {!!prerequisites.length && <> · {t("Builds on", "يعتمد على")} {prerequisites.map(node => text(node.label)).join(", ")}</>}</p>}
            {entry?.lecture && <p className="text-base font-medium text-primary">{entry.lecture}</p>}
            {entry?.parent && <p className="flex flex-wrap items-center gap-1 text-base">
              <button type="button" className="underline" onClick={() => select(entry.parent!.concept_id)}>{text(entry.parent.label)}</button>
              {directParent && <><span aria-hidden="true">›</span><button type="button" className="underline" onClick={() => select(directParent.concept_id, entry.parent!.concept_id)}>{text(directParent.label)}</button></>}
            </p>}
            {!!otherParents.length && <p data-testid="also-part-of" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
              <Link2 className="size-3.5" aria-hidden="true" />{tp(UI.alsoPartOf)}:
              {otherParents.map((parent, i) => <span key={parent.concept_id}>{i > 0 && ", "}<button type="button" className="underline" onClick={() => select(parent.concept_id)}>{text(parent.label)}</button></span>)}
            </p>}
            <h2 id="concept-title" className="text-3xl font-semibold tracking-tight">{text(concept.label)}</h2>
            <div className="flex flex-wrap items-center gap-2"><BandBadge band={concept.evidence_band} /><Badge tone="outline">{tp(NODE_STATE[concept.state])}</Badge></div>
          </header>

          {(!!prerequisites.length || (entry && "sub_concepts" in entry.node && !!entry.node.sub_concepts.length)) && <section className="grid gap-4 sm:grid-cols-2">
            {!!prerequisites.length && <Card className="space-y-2 p-4"><h3 className="text-base font-semibold">{t("Prerequisites", "المتطلبات السابقة")}</h3>
              <ul className="space-y-1">{prerequisites.map(node => <li key={node.concept_id}><button type="button" className="text-start text-base underline" onClick={() => select(node.concept_id)}>{text(node.label)}</button> <span className="text-sm text-muted-foreground">{tp(NODE_STATE[node.state])}</span></li>)}</ul></Card>}
            {entry && "sub_concepts" in entry.node && !!entry.node.sub_concepts.length && <Card className="space-y-2 p-4"><h3 className="text-base font-semibold">{tp(UI.subConcepts)}</h3>
              <ul className="space-y-1">{entry.node.sub_concepts.map(child => <li key={child.concept_id} className={(child.depth ?? 1) > 1 ? "ps-4" : undefined}><button type="button" className="text-start text-base underline" onClick={() => select(child.concept_id, entry.node.concept_id)}>{text(child.label)}</button></li>)}</ul></Card>}
          </section>}

          <ApiFeedback error={actionError} t={t} />
          {warningVisible && readiness.data && <ReadinessWarning data={readiness.data} busy={actionBusy || !online}
            onCheck={(p, remediation) => { void startCheck(readiness.data!.target, p, remediation); }} onContinue={() => { void continueAnyway(readiness.data!); }} />}
          {check && <section role="status" data-testid="prerequisite-check" className="space-y-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-ink">
            <p className="font-semibold">{check.remediation ? t("Prerequisites to review", "متطلبات تحتاج مراجعة") : tp(UI.checkingFor)}: {text(check.prerequisite.label)}</p>
            <p className="text-base">{tp(UI.originalGoal)}: {text(check.target.label)}</p>
            {readiness.data && readiness.data.target.objective_id === check.target.objective_id && <p className="text-base">{reasonText(readiness.data.reason_code, readiness.data.reason, language)}</p>}
            <Button size="sm" variant="outline" onClick={() => setCheck(null)}>{tp(UI.backToGoal)}</Button>
          </section>}

          {practiceConcept && <ConceptExplanation key={`explain:${releaseId}:${practiceConcept.objective_id}`} courseId={courseId} concept={practiceConcept} disabled={!online} />}

          <section aria-labelledby="practice-title" className="space-y-3">
            <h2 id="practice-title" className="text-xl font-semibold">{t("Practice", "التدريب")}{check && <span className="text-lg font-normal text-muted-foreground"> · {text(check.prerequisite.label)}</span>}</h2>
            {practiceConcept && <PracticeCard key={`practice:${releaseId}:${practiceConcept.objective_id}`} courseId={courseId} objectiveId={practiceConcept.objective_id} disabled={!online} onAnswered={() => setRefresh(n => n + 1)} />}
          </section>
        </>}
      </section>

      <div className="hidden space-y-4 xl:block">{contextualTutor}{assist}</div>
    </div>
  </div>;
}

function ReadinessWarning({ data, busy, onCheck, onContinue }: {
  data: LearningReadiness; busy: boolean; onCheck: (prerequisite: ConceptState, remediation: boolean) => void; onContinue: () => void;
}) {
  const { t, tp, text, language } = useLiveSession();
  const warned = data.prerequisites.filter(p => p.warning_level);
  const target = data.remediation_target;
  const remediate = data.recommended_action === "remediate";
  return <section role="alert" data-testid="readiness-warning" data-action={data.recommended_action} className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-ink">
    <h2 className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-4" aria-hidden="true" />{tp(UI.learnFirst)}{data.warning_level && <WarningBadge level={data.warning_level} />}</h2>
    <p className="text-base">{reasonText(data.reason_code, data.reason, language)}</p>
    {remediate && target && <p className="text-base">{tp(UI.originalGoal)}: <strong>{text(data.target.label)}</strong> · {t("Prerequisites to review", "متطلبات تحتاج مراجعة")}: <strong>{text(target.label)}</strong></p>}
    <ul className="space-y-2">{warned.map(p => <li key={p.concept_id} className="flex flex-wrap items-center justify-between gap-2 text-base">
      <span>{text(p.label)} {p.warning_level && <WarningBadge level={p.warning_level} />}</span>
      {!target && <Button size="sm" variant="outline" disabled={busy} onClick={() => onCheck(p, false)}>{tp(UI.startCheck)}</Button>}
    </li>)}</ul>
    <div className="flex flex-wrap gap-2">
      {target && <Button size="sm" disabled={busy} onClick={() => onCheck(target, remediate)}>{remediate ? t("Prerequisites to review", "متطلبات تحتاج مراجعة") : tp(UI.startCheck)}</Button>}
      <Button size="sm" variant="outline" onClick={onContinue}>{tp(UI.continueAnyway)}</Button>
    </div>
  </section>;
}
