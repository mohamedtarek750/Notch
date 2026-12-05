"use client";

import { useState } from "react";
import { Check, CheckCircle2, Circle, Link2, TriangleAlert } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { ConceptNodeState, LearningStructure, StructureNode, SubConcept } from "@/services/api-types";
import { BAND, NODE_STATE, SESSION_TYPE, UI } from "./strings";
import { PanelStatus } from "./panel-status";
import { structureProgress } from "./structure";
import { useLearningSession as useLiveSession } from "./session";

const STATE_ICON: Record<ConceptNodeState, typeof Circle> = { completed: CheckCircle2, available: Circle, locked: TriangleAlert };
const STATE_TONE: Record<ConceptNodeState, string> = { completed: "text-success", available: "text-muted-foreground", locked: "text-warning" };

export { structureProgress } from "./structure";

export function LearningNav({ courseTitle, structure, loading, error, onRetry, selectedId, onSelect, selectedVia }: {
  courseTitle: string; structure: LearningStructure | null; loading: boolean; error: unknown; onRetry: () => void;
  selectedId: string | null; onSelect: (conceptId: string, via?: string) => void;
  /** The top-level concept a shared sub-concept was opened under; that occurrence is the selected one. */
  selectedVia?: string | null;
}) {
  const { t, tp, text } = useLiveSession();
  const progress = structure ? structureProgress(structure) : null;
  const [view, setView] = useState<"route" | "list">("route");
  const names = new Map((structure ? [...structure.lectures.flatMap(lecture => lecture.concepts), ...structure.unassigned].flatMap(node => [node, ...node.sub_concepts]) : []).map(node => [node.concept_id, text(node.label)]));
  /** The route's "ready next" stop: the first top-level concept the backend marks available (not completed, not locked). */
  const nextId = structure ? [...structure.lectures.flatMap(lecture => lecture.concepts), ...structure.unassigned].find(node => node.state === "available")?.concept_id : undefined;
  const empty = !!structure && !structure.lectures.some(lecture => lecture.concepts.length) && !structure.unassigned.length;

  /** `root` is the top-level concept a sub-concept is shown under (its parent-specific context). */
  const item = (node: StructureNode | SubConcept, root?: StructureNode) => {
    const Icon = STATE_ICON[node.state];
    const sub = root ? node as SubConcept : null;
    const selected = node.concept_id === selectedId && (!root || !selectedVia || selectedVia === root.concept_id);
    const others = sub?.shared ? (sub.parent_ids ?? []).filter(id => id !== sub.parent_id).map(id => names.get(id)).filter(Boolean).join(", ") : "";
    return <button type="button" onClick={() => onSelect(node.concept_id, root?.concept_id)} aria-current={selected ? "true" : undefined}
      data-testid="nav-concept" data-state={node.state} data-shared={sub?.shared ? "true" : undefined}
      className={cn("flex w-full items-start gap-2 rounded-lg px-2 py-2 text-start text-base outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", sub && ((sub.depth ?? 1) > 1 ? "ps-11" : "ps-7"), selected && "bg-secondary font-semibold text-primary")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", STATE_TONE[node.state])} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">{text(node.label)}
          {others && <span data-testid="shared-concept" role="img" aria-label={`${tp(UI.alsoPartOf)}: ${others}`} title={`${tp(UI.alsoPartOf)}: ${others}`} className="inline-flex shrink-0 text-muted-foreground"><Link2 className="size-3.5" aria-hidden="true" /></span>}
        </span>
        <span className="block text-sm font-normal text-muted-foreground">{tp(NODE_STATE[node.state])} · {tp(BAND[node.evidence_band])}</span>
      </span>
    </button>;
  };
  const coverage = (node: StructureNode) => node.sub_concept_coverage && node.sub_concept_coverage.total > 0
    ? <span data-testid="sub-concept-coverage" className="block text-sm font-normal text-muted-foreground">{tp(UI.subConceptsMastered)}: <span className="tabular-nums">{node.sub_concept_coverage.mastered} / {node.sub_concept_coverage.total}</span></span>
    : null;
  const subList = (node: StructureNode, className: string) => !!node.sub_concepts.length &&
    <ul className={className}>{node.sub_concepts.map(sub => <li key={sub.concept_id}>{item(sub, node)}</li>)}</ul>;
  const list = (nodes: StructureNode[]) => <ul className="space-y-0.5">{nodes.map(node => <li key={node.concept_id}>
    {item(node)}
    {subList(node, "space-y-0.5")}
  </li>)}</ul>;

  /** One stop on the route. `locked` stays selectable (it only warns), so every stop is a button. */
  const stop = (node: StructureNode, position: number, last: boolean) => {
    const selected = node.concept_id === selectedId;
    const ready = node.concept_id === nextId;
    const needs = node.state === "locked" ? node.prerequisite_ids.map(id => names.get(id)).filter(Boolean).join(", ") : "";
    return <li key={node.concept_id} data-testid="route-stop" data-state={node.state} data-ready={ready ? "true" : undefined}
      className={cn("relative ps-11 before:absolute before:start-[1.1rem] before:top-0 before:h-full before:w-0.5 before:bg-border", position === 0 && "before:top-5 before:h-[calc(100%-1.25rem)]", last && "before:h-5", node.state === "completed" && "before:bg-success")}>
      <span aria-hidden="true" className={cn("absolute start-2.5 top-2.5 z-10 grid size-6 place-items-center rounded-full border-2 bg-card text-xs font-bold",
        node.state === "completed" && "border-success bg-success text-white", node.state === "locked" && "border-border text-muted-foreground", ready && "border-primary text-primary ring-4 ring-primary/20")}>
        {node.state === "completed" ? <Check className="size-3.5" /> : position + 1}
      </span>
      <button type="button" onClick={() => onSelect(node.concept_id)} aria-current={selected ? "true" : undefined} data-testid="nav-concept" data-state={node.state}
        className={cn("block w-full rounded-lg px-2 py-2 text-start outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", node.state === "locked" && !selected && "opacity-70", selected && "bg-secondary text-primary")}>
        <span className={cn("block text-base leading-snug", selected ? "font-semibold" : "font-medium")}>{text(node.label)}</span>
        <span className="block text-sm font-normal text-muted-foreground">
          {ready ? t("Ready next", "جاهز تاليًا") : tp(NODE_STATE[node.state])} · {tp(BAND[node.evidence_band])}
        </span>
        {needs && <span className="block text-sm font-normal text-warning">{t("Builds on", "يعتمد على")}: {needs}</span>}
        {coverage(node)}
      </button>
      {subList(node, "pb-1")}
    </li>;
  };
  const routeList = (nodes: StructureNode[]) => <ol className="m-0 list-none p-0">{nodes.map((node, i) => stop(node, i, i === nodes.length - 1))}</ol>;
  const show = (nodes: StructureNode[]) => view === "route" ? routeList(nodes) : list(nodes);

  return <nav aria-label={t("Course navigation", "التنقل في المقرر")} className="space-y-4">
    <div className="space-y-2">
      <p className="text-base font-medium text-primary">{t("Course", "المقرر")}</p>
      <h2 className="text-xl font-semibold leading-tight">{courseTitle}</h2>
      {progress && <div className="space-y-1">
        <div className="flex justify-between text-sm text-muted-foreground"><span>{t("Course progress", "تقدم المقرر")}</span><span className="tabular-nums">{progress.done} / {progress.total}</span></div>
        <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} tone="success" aria-label={t("Course progress", "تقدم المقرر")} />
      </div>}
    </div>
    {structure && <div role="group" aria-label={t("Concept view", "عرض المفاهيم")} className="flex rounded-lg bg-muted p-0.5">
      {(["route", "list"] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} data-testid={`nav-view-${v}`}
        className={cn("flex-1 rounded-md px-2 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v ? "bg-card text-primary shadow-sm" : "text-muted-foreground")}>
        {v === "route" ? t("Route", "المسار") : t("List", "قائمة")}</button>)}
    </div>}
    <PanelStatus loading={loading && !structure} error={error} onRetry={onRetry} empty={empty} emptyText={t("No learning concepts are available here yet.", "لا توجد مفاهيم تعلم متاحة هنا بعد.")} />
    {structure && <div className="space-y-4">
      {structure.lectures.filter(lecture => lecture.concepts.length).map(lecture => <section key={lecture.key} aria-label={lecture.title} className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 px-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{lecture.title}
          {lecture.session_type && lecture.session_type !== "lecture" && <span data-testid="session-type" className="rounded-full border px-2 py-0.5 text-xs font-medium normal-case tracking-normal">{tp(SESSION_TYPE[lecture.session_type])}</span>}
        </h3>
        {show(lecture.concepts)}
      </section>)}
      {!!structure.unassigned.length && <section aria-label={t("Concepts", "المفاهيم")} className="space-y-1">
        <h3 className="px-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{t("Concepts", "المفاهيم")}</h3>
        {show(structure.unassigned)}
      </section>}
    </div>}
  </nav>;
}
