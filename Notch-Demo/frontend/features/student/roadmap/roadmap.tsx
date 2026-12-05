"use client";
import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Background,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BookOpen, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, CircleDashed, GraduationCap, Layers, Lock, Maximize2, Minus,
  PanelRightClose, PanelRightOpen, Plus, RotateCcw, Search, Sparkles,
} from "lucide-react";
import { api } from "@/services/api-client";
import type { GraphRelease, LearningReadiness, LearningStructure, RoadmapCourse, SubConcept } from "@/services/api-types";
import { cn } from "@/lib/utils";
import { useStudent } from "@/features/student/portal/context";
import { PageTitle } from "@/features/student/portal/ui";
import {
  BAND_LABEL_W, NODE_H, NODE_W, bandCounts, bandLabel, conceptKnowledge, courseEdges, courseKnowledge, currentRowKeys, gapLabel,
  groupOf, highlight, layered, layoutRows, learningAction, lectureKnowledge, levelKey, masteryPercent, matchesFilters,
  prerequisiteGaps, rowsWithOptions, trail, uniqueSubConcepts,
  type Focus, type GapKind, type KnowledgeGraph, type KnowledgeNode, type Level, type PlacedCourse, type ReadyRoadmap,
  type RelationKind, type Row, type StatusFilter,
} from "./model";

type T = ReturnType<typeof useStudent>["t"];
type Lang = "ar" | "en";

/* ---------------- Visual vocabulary (tokens only, so both themes follow the design system) ---------------- */

const relationStyle: Record<RelationKind | "academic", { stroke: string; dash?: string; label: [string, string] }> = {
  academic: { stroke: "var(--color-primary)", label: ["Official course prerequisite", "متطلب أكاديمي رسمي"] },
  prerequisite: { stroke: "var(--color-primary)", label: ["Concept prerequisite", "متطلب مفهومي"] },
  related: { stroke: "var(--color-info)", dash: "2 5", label: ["Related knowledge", "معرفة مرتبطة"] },
  hierarchy: { stroke: "var(--color-muted-foreground)", dash: "8 4", label: ["Contains (part of)", "احتواء (جزء من)"] },
  supporting: { stroke: "var(--color-success)", dash: "1 4", label: ["Supporting reference knowledge", "معرفة مرجعية داعمة"] },
  sequence: { stroke: "var(--color-muted-foreground)", label: ["Sequence", "تسلسل"] },
};

const statusCopy: Record<RoadmapCourse["status"], [string, string]> = {
  completed: ["Completed", "مكتمل"],
  enrolled: ["Currently enrolled", "مسجَّل حاليًا"],
  not_enrolled: ["Not enrolled", "غير مسجَّل"],
};

const kindCopy: Record<RoadmapCourse["kind"], [string, string]> = {
  course: ["Course", "مقرر"],
  elective: ["Elective group", "مجموعة اختيارية"],
  internship: ["Internship", "تدريب ميداني"],
  project: ["Project", "مشروع"],
  elective_option: ["Elective option", "خيار اختياري"],
};

const recordCopy: Record<"completed" | "failed" | "withdrawn", [string, string]> = {
  completed: ["Completed", "مكتمل"],
  failed: ["Not passed", "لم يُجتز"],
  withdrawn: ["Withdrawn", "منسحب"],
};

const flowVars = {
  "--xy-background-color": "var(--color-background)",
  "--xy-background-pattern-color": "var(--color-border)",
  "--xy-minimap-background-color": "var(--color-card)",
  "--xy-minimap-mask-background-color": "color-mix(in oklab, var(--color-foreground) 12%, transparent)",
  "--xy-minimap-mask-stroke-color": "var(--color-primary)",
  "--xy-minimap-node-background-color": "var(--color-secondary)",
  "--xy-minimap-node-stroke-color": "var(--color-primary)",
  "--xy-edge-label-background-color": "var(--color-card)",
  "--xy-edge-label-color": "var(--color-foreground)",
  "--xy-attribution-background-color": "transparent",
} as CSSProperties;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/* ---------------- Node renderers ---------------- */

type CourseNodeData = {
  placed: PlacedCourse; lang: Lang; t: T; selected: boolean; dim: boolean; related: boolean; group?: { select: number | null; options: number; expanded: boolean };
  onSelect: (id: string) => void; onToggle?: () => void;
};
type BandNodeData = { label: string; current: boolean; options: boolean; t: T };
type KnowledgeNodeData = { node: KnowledgeNode; lang: Lang; t: T; selected: boolean; dim: boolean; gap?: GapKind; showGaps: boolean; onSelect: (id: string) => void };

const hidden = "!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent";

const CourseNodeView = memo(function CourseNodeView({ data }: NodeProps<Node<CourseNodeData, "course">>) {
  const { placed, t, selected, dim, related, group } = data;
  const status = placed.course.status;
  const option = placed.course.kind === "elective_option";
  return (
    <div style={{ width: NODE_W, height: NODE_H }} className={cn("transition-opacity duration-150 motion-reduce:transition-none", dim && "opacity-30")}>
      <Handle type="target" position={Position.Top} isConnectable={false} className={hidden} />
      <button
        type="button"
        data-testid="roadmap-course"
        data-status={status}
        aria-pressed={selected}
        aria-label={`${placed.course.code} ${placed.course.title}, ${t(...statusCopy[status])}${group ? `, ${t(...kindCopy.elective)}` : ""}`}
        onClick={() => data.onSelect(placed.id)}
        className={cn(
          "nopan grid size-full content-center gap-0.5 rounded-xl border bg-card px-3 text-start text-card-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
          status === "enrolled" && "border-primary bg-secondary text-secondary-foreground",
          status === "completed" && "border-success/60 bg-success-soft",
          status === "not_enrolled" && "border-border",
          (group || option) && status === "not_enrolled" && "border-dashed",
          selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
          related && !selected && "border-primary",
        )}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          {status === "completed" ? <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" /> : status === "enrolled" ? <BookOpen className="size-3.5 text-primary" aria-hidden="true" /> : group ? <Layers className="size-3.5" aria-hidden="true" /> : <CircleDashed className="size-3.5" aria-hidden="true" />}
          <span className="truncate">{placed.course.code}{placed.course.credit_hours != null ? ` · ${placed.course.credit_hours} ${t("CH", "س.م")}` : ""}</span>
        </span>
        <strong className="line-clamp-1 text-[13px] font-semibold leading-tight">{placed.course.title}</strong>
        <span className={cn("text-[11px]", status === "enrolled" ? "text-primary" : status === "completed" ? "text-success-ink" : "text-muted-foreground")}>
          {group ? `${t("Elective group", "مجموعة اختيارية")}${group.select ? ` · ${t(`choose ${group.select}`, `اختر ${group.select}`)}` : ""}` : t(...statusCopy[status])}
        </span>
      </button>
      {group && data.onToggle ? (
        <button
          type="button"
          onClick={data.onToggle}
          aria-expanded={group.expanded}
          aria-label={group.expanded ? t("Hide elective options", "إخفاء الخيارات") : t("Show elective options", "عرض الخيارات")}
          className="nopan absolute -bottom-3 end-2 grid h-6 place-items-center rounded-full border bg-card px-2 text-[11px] text-muted-foreground shadow-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-1">{group.expanded ? <ChevronUp className="size-3" aria-hidden="true" /> : <ChevronDown className="size-3" aria-hidden="true" />}{group.options}</span>
        </button>
      ) : null}
      <Handle type="source" position={Position.Bottom} isConnectable={false} className={hidden} />
    </div>
  );
});

const BandNodeView = memo(function BandNodeView({ data, width, height }: NodeProps<Node<BandNodeData, "band">>) {
  return (
    <div
      style={{ width, height }}
      className={cn(
        "pointer-events-none rounded-2xl border bg-card/40",
        data.current && "border-dashed border-primary bg-secondary/40",
        data.options && "border-dashed bg-muted/40",
      )}
    >
      <p className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-[.12em] text-muted-foreground" style={{ width: BAND_LABEL_W }}>
        {data.label}
        {data.current ? <span className="mt-1 block text-primary">{data.t("Current semester", "الفصل الحالي")}</span> : null}
      </p>
    </div>
  );
});

const KnowledgeNodeView = memo(function KnowledgeNodeView({ data }: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { node, lang, t, selected, dim, gap, showGaps } = data;
  const percent = masteryPercent(node.state);
  const band = node.state?.evidence_band;
  const label = node.label[lang] || node.label.en;
  const typeLabel = { lecture: t("Lecture", "محاضرة"), concept: t("Concept", "مفهوم"), foundation: t("Supporting knowledge", "معرفة داعمة"), outside: t("From another lecture", "من محاضرة أخرى"), sub_concept: t("Sub-concept", "مفهوم فرعي") }[node.kind];
  const warn = showGaps && (gap === "confirmed" || gap === "suspected" || gap === "low_mastery" || band === "developing");
  return (
    <div style={{ width: 200, height: 76 }} className={cn("transition-opacity duration-150 motion-reduce:transition-none", dim && "opacity-30")}>
      <Handle type="target" position={Position.Top} isConnectable={false} className={hidden} />
      <button
        type="button"
        data-testid="roadmap-knowledge"
        data-kind={node.kind}
        aria-pressed={selected}
        aria-label={`${typeLabel}: ${label}${node.state ? `, ${t(...bandLabel(band))}` : ""}${gap ? `, ${t(...gapLabel(gap))}` : ""}`}
        onClick={() => data.onSelect(node.id)}
        className={cn(
          "nopan grid size-full content-center gap-1 rounded-xl border bg-card px-3 text-start shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
          node.kind === "lecture" && "border-primary/50",
          (node.kind === "foundation" || node.kind === "outside") && "border-dashed",
          node.kind === "sub_concept" && "rounded-full",
          warn && "border-warning bg-warning-soft",
          showGaps && band === "mastered" && !gap && "border-success/60",
          selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
        )}
      >
        <span className="text-[11px] text-muted-foreground">{typeLabel}</span>
        <strong className="line-clamp-1 text-[13px] font-semibold leading-tight">{label}</strong>
        {node.counts ? (
          <span className="text-[11px] text-muted-foreground">{t(`${node.counts.mastered} of ${node.counts.total} mastered`, `${node.counts.mastered} من ${node.counts.total} متقَنة`)}</span>
        ) : node.state ? (
          <span className={cn("flex items-center gap-1.5 text-[11px]", gap ? "text-warning-ink" : band === "mastered" ? "text-success-ink" : "text-muted-foreground")}>
            {percent != null ? <span className="font-semibold">{percent}%</span> : null}
            <span className="truncate">{gap ? t(...gapLabel(gap)) : t(...bandLabel(band))}</span>
          </span>
        ) : null}
        {node.state && percent != null ? (
          <span className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className={cn("block h-full", band === "mastered" ? "bg-success" : "bg-warning")} style={{ width: `${percent}%` }} /></span>
        ) : null}
      </button>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className={hidden} />
    </div>
  );
});

const nodeTypes = { course: CourseNodeView, band: BandNodeView, knowledge: KnowledgeNodeView };

/* ---------------- Canvas helpers ---------------- */

function edgeOf(id: string, source: string, target: string, kind: RelationKind | "academic", state: "normal" | "on" | "off", label?: string): Edge {
  const style = relationStyle[kind];
  return {
    id, source, target, label,
    type: "smoothstep",
    focusable: false,
    selectable: false,
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, color: style.stroke, width: 16, height: 16 },
    style: { stroke: style.stroke, strokeDasharray: style.dash, strokeWidth: state === "on" ? 2.4 : 1.4, opacity: state === "off" ? 0.12 : state === "on" ? 1 : 0.55 },
    labelStyle: { fontSize: 10 },
    zIndex: state === "on" ? 2 : 0,
  };
}

function ZoomControls({ t }: { t: T }) {
  const flow = useReactFlow();
  const zoom = useStore(s => s.transform[2]);
  const duration = reducedMotion() ? 0 : 200;
  const button = "grid size-9 place-items-center rounded-lg text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="absolute bottom-3 start-3 z-10 flex items-center gap-1 rounded-xl border bg-card p-1 shadow-sm">
      <button type="button" className={button} onClick={() => flow.zoomOut({ duration })} aria-label={t("Zoom out", "تصغير")}><Minus className="size-4" aria-hidden="true" /></button>
      <span className="w-12 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">{Math.round(zoom * 100)}%</span>
      <button type="button" className={button} onClick={() => flow.zoomIn({ duration })} aria-label={t("Zoom in", "تكبير")}><Plus className="size-4" aria-hidden="true" /></button>
      <button type="button" className={button} onClick={() => flow.fitView({ duration, padding: 0.12 })} aria-label={t("Fit to view", "ملاءمة العرض")}><Maximize2 className="size-4" aria-hidden="true" /></button>
    </div>
  );
}

/** Restores the saved viewport of a level, or fits the graph the first time it is shown. */
const READABLE_ZOOM = 0.8;

function ViewportKeeper({ levelId, saved, ready, focusIds, centerId }: { levelId: string; saved: Map<string, Viewport>; ready: boolean; focusIds?: string[]; centerId?: string }) {
  const flow = useReactFlow();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || applied.current === levelId) return;
    applied.current = levelId;
    const view = saved.get(levelId);
    requestAnimationFrame(() => {
      if (view) return void flow.setViewport(view);
      void flow.fitView({ padding: 0.08, duration: 0, ...(focusIds?.length ? { nodes: focusIds.map(id => ({ id })) } : {}) }).then(() => {
        // A wide curriculum fitted to the canvas is unreadable: centre the current course at a readable zoom instead.
        const center = centerId ? flow.getNode(centerId) : undefined;
        if (center && flow.getZoom() < READABLE_ZOOM) flow.setCenter(center.position.x + NODE_W / 2, center.position.y + NODE_H / 2, { zoom: READABLE_ZOOM, duration: 0 });
      });
    });
  }, [flow, levelId, ready, saved, focusIds, centerId]);
  return null;
}

function Legend({ kinds, t, open, onToggle }: { kinds: (RelationKind | "academic")[]; t: T; open: boolean; onToggle: () => void }) {
  return (
    <div className="absolute end-3 top-3 z-10 max-w-[15rem] rounded-xl border bg-card/95 p-2 text-xs shadow-sm backdrop-blur">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-0.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t("Legend", "دليل الرموز")}{open ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
      </button>
      {open ? (
        <ul className="mt-2 grid gap-1.5 px-1">
          {kinds.map(kind => (
            <li key={kind} className="flex items-center gap-2">
              <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="22" y2="4" stroke={relationStyle[kind].stroke} strokeWidth="2" strokeDasharray={relationStyle[kind].dash} /><path d="M22 0 L28 4 L22 8 Z" fill={relationStyle[kind].stroke} /></svg>
              <span>{t(...relationStyle[kind].label)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* ---------------- Page ---------------- */

type Loaded<T> = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; value: T };
type CourseKnowledgeData = { structure: LearningStructure; graph: GraphRelease | null };

const STORAGE = "notch-roadmap-context";
type Saved = { level: Level; selected: Record<string, string | null>; viewports: Record<string, Viewport>; view: "full" | "semester" };

function readSaved(): Saved | null {
  try {
    const raw = sessionStorage.getItem(STORAGE);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

export function StudentRoadmap() {
  const { t } = useStudent();
  const [state, setState] = useState<Loaded<Awaited<ReturnType<typeof api.roadmap>>>>({ status: "loading" });
  useEffect(() => {
    let live = true;
    api.roadmap().then(value => live && setState({ status: "ready", value }), error => live && setState({ status: "error", error }));
    return () => { live = false; };
  }, []);
  return (
    <div className="animate-fade-in">
      <PageTitle
        eyebrow={t("ACADEMIC JOURNEY", "رحلتك الأكاديمية")}
        title={t("Your Roadmap", "خريطتك الأكاديمية")}
        description={t("Explore how your academic journey and knowledge connect.", "استكشف كيف ترتبط رحلتك الأكاديمية بمعرفتك.")}
      />
      {state.status === "loading" ? <div className="h-[32rem] animate-pulse rounded-2xl bg-muted" aria-label={t("Loading your roadmap", "جارٍ تحميل خريطتك")} /> : null}
      {state.status === "error" ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-ink">
          {t("Your roadmap could not be loaded. Check the connection and reload.", "تعذّر تحميل خريطتك. تحقّق من الاتصال وأعد التحميل.")}
        </p>
      ) : null}
      {state.status === "ready" && state.value.state === "no_curriculum" ? (
        <div className="rounded-2xl border bg-card p-8 text-center">
          <GraduationCap className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-semibold">{t("No curriculum is assigned to you yet", "لم تُسنَد إليك خطة دراسية بعد")}</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
            {t("Your academic administration assigns the official published curriculum of your program. Once assigned, it appears here.", "تُسند إدارة شؤونك الأكاديمية الخطة الرسمية المنشورة لبرنامجك، وتظهر هنا فور إسنادها.")}
          </p>
        </div>
      ) : null}
      {state.status === "ready" && state.value.state === "ready" ? (
        <ReactFlowProvider><RoadmapWorkspace roadmap={state.value} /></ReactFlowProvider>
      ) : null}
    </div>
  );
}

function RoadmapWorkspace({ roadmap }: { roadmap: ReadyRoadmap }) {
  const { t, language } = useStudent();
  const lang: Lang = language === "ar" ? "ar" : "en";
  const flow = useReactFlow();
  const [saved] = useState<Saved | null>(() => (typeof window === "undefined" ? null : readSaved()));
  const [level, setLevel] = useState<Level>(() => saved?.level ?? { kind: "roadmap" });
  const [selectedBy, setSelectedBy] = useState<Record<string, string | null>>(() => saved?.selected ?? {});
  const [viewports] = useState(() => new Map<string, Viewport>(Object.entries(saved?.viewports ?? {})));
  const [view, setView] = useState<"full" | "semester">(() => saved?.view ?? "full");
  const [query, setQuery] = useState("");
  const [levelFilter, setLevelFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [focus, setFocus] = useState<Focus>("direct");
  const [relation, setRelation] = useState<RelationKind | "all">("all");
  const [knowledgeMode, setKnowledgeMode] = useState<"normal" | "gaps">("normal");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [panelOpen, setPanelOpen] = useState(true);
  const [legendOpen, setLegendOpen] = useState(() => typeof window === "undefined" || window.matchMedia?.("(min-width: 640px)").matches !== false);
  const [knowledge, setKnowledge] = useState<Record<string, Loaded<CourseKnowledgeData>>>({});
  const key = levelKey(level);
  const selected = selectedBy[key] ?? null;
  const select = useCallback((id: string | null) => setSelectedBy(prev => ({ ...prev, [key]: id })), [key]);

  // Remember the drill-down position so returning from a learning page restores it.
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE, JSON.stringify({ level, selected: selectedBy, viewports: Object.fromEntries(viewports), view } satisfies Saved));
    } catch { /* Context is only kept for this visit. */ }
  }, [level, selectedBy, view, viewports]);

  const navigate = useCallback((next: Level) => {
    viewports.set(key, flow.getViewport());
    setLevel(next);
  }, [flow, key, viewports]);

  const courseId = level.kind === "roadmap" ? null : level.courseId;
  const requested = useRef(new Set<string>());
  useEffect(() => {
    if (!courseId || requested.current.has(courseId)) return;
    requested.current.add(courseId);
    Promise.all([api.structure(courseId), api.graph(courseId).catch(() => null)]).then(
      ([structure, graph]) => setKnowledge(prev => ({ ...prev, [courseId]: { status: "ready", value: { structure, graph } } })),
      error => setKnowledge(prev => ({ ...prev, [courseId]: { status: "error", error } })),
    );
  }, [courseId]);

  /* ----- academic level ----- */
  const rows = useMemo(() => rowsWithOptions(roadmap, expanded), [roadmap, expanded]);
  const current = useMemo(() => currentRowKeys(rows), [rows]);
  const shownRows: Row[] = useMemo(() => {
    if (view === "full") return rows;
    return rows.filter(row => current.has(row.key) || (row.optionsOf && rows.some(r => current.has(r.key) && row.key.startsWith(r.key))));
  }, [rows, view, current]);
  const placedById = useMemo(() => new Map(rows.flatMap(r => r.courses.map(p => [p.id, p] as const))), [rows]);
  const academic = useMemo(() => courseEdges(rows), [rows]);

  /* ----- knowledge levels ----- */
  const loaded: Loaded<CourseKnowledgeData> | undefined = courseId ? knowledge[courseId] ?? { status: "loading" } : undefined;
  const data = loaded?.status === "ready" ? loaded.value : null;
  const knowledgeGraph: KnowledgeGraph | null = useMemo(() => {
    if (!data || level.kind === "roadmap") return null;
    if (level.kind === "course") return courseKnowledge(data.structure);
    if (level.kind === "lecture") return lectureKnowledge(data.structure, level.lectureKey, data.graph?.edges ?? []);
    return conceptKnowledge(data.structure, level.conceptId);
  }, [data, level]);

  const selectedKnowledge = knowledgeGraph?.nodes.find(n => n.id === selected) ?? null;
  const readinessTarget = level.kind === "roadmap" ? null : selectedKnowledge?.state && selectedKnowledge.kind !== "lecture" ? selectedKnowledge.state.objective_id : null;
  const [readiness, setReadiness] = useState<Record<string, Loaded<LearningReadiness>>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!courseId || !readinessTarget) return;
    const id = `${courseId}:${readinessTarget}`;
    if (asked.current.has(id)) return;
    asked.current.add(id);
    api.learningReadiness(courseId, readinessTarget).then(
      value => setReadiness(prev => ({ ...prev, [id]: { status: "ready", value } })),
      error => setReadiness(prev => ({ ...prev, [id]: { status: "error", error } })),
    );
  }, [courseId, readinessTarget]);
  const readinessState: Loaded<LearningReadiness> | undefined = useMemo(
    () => courseId && readinessTarget ? readiness[`${courseId}:${readinessTarget}`] ?? { status: "loading" } : undefined,
    [courseId, readinessTarget, readiness],
  );
  const gaps = useMemo(() => readinessState?.status === "ready" ? prerequisiteGaps(readinessState.value) : new Map<string, GapKind>(), [readinessState]);

  /* ----- React Flow nodes and edges ----- */
  const { nodes, edges, relations } = useMemo(() => {
    if (level.kind === "roadmap") {
      const { placements, bands } = layoutRows(shownRows, current);
      const shown = new Set(shownRows.flatMap(r => r.courses.map(p => p.id)));
      const visibleEdges = academic.edges.filter(e => shown.has(e.from) && shown.has(e.to));
      const lit = highlight(visibleEdges, selected && shown.has(selected) ? selected : null, focus);
      const position = new Map(placements.map(p => [p.id, p]));
      const filtering = query.trim() !== "" || levelFilter !== "all" || statusFilter !== "all";
      const nodes: Node[] = [
        ...bands.map(band => ({
          id: `band:${band.key}`, type: "band", position: { x: band.x, y: band.y }, width: band.width, height: band.height,
          data: { label: band.label, current: band.current, options: band.options, t } satisfies BandNodeData,
          selectable: false, draggable: false, focusable: false, zIndex: -1,
        })),
        ...shownRows.flatMap(row => row.courses.map(placed => {
          const group = !placed.group ? groupOf(roadmap, placed.course.code) : undefined;
          const match = matchesFilters(placed, { level: levelFilter, status: statusFilter, query });
          return {
            id: placed.id, type: "course", position: position.get(placed.id)!, draggable: false, focusable: false,
            data: {
              placed, lang, t, selected: selected === placed.id,
              dim: (lit ? !lit.nodes.has(placed.id) : false) || (filtering && !match),
              related: Boolean(lit?.nodes.has(placed.id)),
              group: group ? { select: group.select, options: group.options.length, expanded: expanded.has(group.code) } : undefined,
              onSelect: (id: string) => select(id === selected ? null : id),
              onToggle: group ? () => setExpanded(prev => { const next = new Set(prev); if (next.has(group.code)) next.delete(group.code); else next.add(group.code); return next; }) : undefined,
            } satisfies CourseNodeData,
          } as Node;
        })),
      ];
      const edges = visibleEdges.map(e => edgeOf(e.id, e.from, e.to, "academic", lit ? (lit.edges.has(e.id) ? "on" : "off") : "normal"));
      return { nodes, edges, relations: ["academic"] as (RelationKind | "academic")[] };
    }
    if (!knowledgeGraph) return { nodes: [], edges: [], relations: [] };
    const kept = knowledgeGraph.edges.filter(e => relation === "all" || e.kind === relation);
    const lit = highlight(kept, selected, "direct");
    const placements = new Map(layered(knowledgeGraph, 236, 132).map(p => [p.id, p]));
    const nodes: Node[] = knowledgeGraph.nodes.map(node => ({
      id: node.id, type: "knowledge", position: placements.get(node.id)!, draggable: false, focusable: false,
      data: {
        node, lang, t, selected: selected === node.id, dim: lit ? !lit.nodes.has(node.id) : false,
        gap: node.state ? gaps.get(node.state.concept_id) : undefined, showGaps: knowledgeMode === "gaps" || gaps.size > 0,
        onSelect: (id: string) => select(id === selected ? null : id),
      } satisfies KnowledgeNodeData,
    }));
    const edges = kept.map(e => edgeOf(e.id, e.from, e.to, e.kind, lit ? (lit.edges.has(e.id) ? "on" : "off") : "normal"));
    return { nodes, edges, relations: [...new Set(knowledgeGraph.edges.map(e => e.kind))] as RelationKind[] };
  }, [level, shownRows, current, academic, selected, focus, query, levelFilter, statusFilter, roadmap, lang, t, expanded, select, knowledgeGraph, relation, gaps, knowledgeMode]);

  // First view of the full roadmap: the full width, around the current semester (all rows stay loaded).
  const focusIds = useMemo(() => {
    if (level.kind !== "roadmap" || view !== "full" || shownRows.length <= 4) return undefined;
    const index = Math.max(0, shownRows.findIndex(r => current.has(r.key)));
    const from = Math.max(0, Math.min(index - 1, shownRows.length - 4));
    return shownRows.slice(from, from + 4).map(r => `band:${r.key}`);
  }, [level.kind, view, shownRows, current]);

  const searchFirst = () => {
    const match = rows.flatMap(r => r.courses).find(p => matchesFilters(p, { level: "all", status: "all", query }));
    if (!match) return;
    const node = flow.getNode(match.id);
    if (node) flow.setCenter(node.position.x + NODE_W / 2, node.position.y + NODE_H / 2, { zoom: 1.1, duration: reducedMotion() ? 0 : 300 });
    select(match.id);
  };

  const resetHighlight = () => { select(null); setQuery(""); setLevelFilter("all"); setStatusFilter("all"); setRelation("all"); };
  const title = roadmap.curriculum.major_name?.[lang] ?? roadmap.curriculum.program_title ?? roadmap.curriculum.major_id;
  const selectedPlaced = level.kind === "roadmap" && selected ? placedById.get(selected) ?? null : null;
  const control = "min-h-10 rounded-lg border bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <section aria-label={t("Academic roadmap", "الخريطة الأكاديمية")} className="space-y-3">
      <nav aria-label={t("Breadcrumb", "مسار التنقل")} className="flex flex-wrap items-center gap-1 text-sm">
        <span className="text-muted-foreground">{title}</span>
        {trail(level).map((step, index, all) => {
          const label = step.kind === "roadmap" ? t("Academic Roadmap", "الخريطة الأكاديمية") : step.kind === "course" ? `${step.code} · ${step.title}` : step.kind === "lecture" ? step.lectureTitle : step.conceptTitle;
          const last = index === all.length - 1;
          return (
            <span key={levelKey(step)} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
              {last ? <span aria-current="page" className="font-medium text-primary">{label}</span>
                : <button type="button" className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => navigate(step)}>{label}</button>}
            </span>
          );
        })}
        <span className="ms-auto text-xs text-muted-foreground">{t("Curriculum", "الخطة")} {roadmap.curriculum.label} · {t("version", "الإصدار")} {roadmap.curriculum.version}</span>
      </nav>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2" role="toolbar" aria-label={t("Graph controls", "أدوات الخريطة")}>
        {level.kind === "roadmap" ? (
          <div className="flex rounded-lg bg-muted p-1" role="group" aria-label={t("View", "العرض")}>
            {(["full", "semester"] as const).map(v => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v ? "bg-secondary text-secondary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {v === "full" ? t("Full roadmap", "الخريطة الكاملة") : t("My semester", "فصلي الحالي")}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex rounded-lg bg-muted p-1" role="group" aria-label={t("View", "العرض")}>
            {(["normal", "gaps"] as const).map(v => (
              <button key={v} type="button" aria-pressed={knowledgeMode === v} onClick={() => setKnowledgeMode(v)} className={cn("min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", knowledgeMode === v ? "bg-secondary text-secondary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {v === "normal" ? t("Normal view", "العرض العادي") : t("Knowledge gaps", "الفجوات المعرفية")}
              </button>
            ))}
          </div>
        )}
        {level.kind === "roadmap" ? (
          <>
            <label className="flex min-w-[12rem] flex-1 items-center gap-2 rounded-lg border bg-card px-3">
              <Search className="size-4 text-muted-foreground" aria-hidden="true" />
              <input className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label={t("Search courses", "البحث في المقررات")} placeholder={t("Search courses…", "ابحث في المقررات…")} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") searchFirst(); }} />
            </label>
            <select className={control} aria-label={t("Academic level", "المستوى الأكاديمي")} value={String(levelFilter)} onChange={e => setLevelFilter(e.target.value === "all" ? "all" : Number(e.target.value))}>
              <option value="all">{t("All levels", "كل المستويات")}</option>
              {roadmap.levels.map(l => <option key={l.level} value={l.level}>{l.label}</option>)}
            </select>
            <select className={control} aria-label={t("Enrollment", "حالة التسجيل")} value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)}>
              <option value="all">{t("All statuses", "كل الحالات")}</option>
              <option value="enrolled">{t("Currently enrolled", "مسجَّل حاليًا")}</option>
              <option value="completed">{t("Completed", "مكتمل")}</option>
              <option value="not_enrolled">{t("Not enrolled", "غير مسجَّل")}</option>
            </select>
            <select className={control} aria-label={t("Highlight", "التمييز")} value={focus} onChange={e => setFocus(e.target.value as Focus)}>
              <option value="direct">{t("Direct prerequisites", "المتطلبات المباشرة")}</option>
              <option value="chain">{t("Complete prerequisite chain", "سلسلة المتطلبات كاملة")}</option>
            </select>
          </>
        ) : (
          <select className={control} aria-label={t("Relationships", "العلاقات")} value={relation} onChange={e => setRelation(e.target.value as RelationKind | "all")}>
            <option value="all">{t("All relationships", "كل العلاقات")}</option>
            {relations.map(r => <option key={r} value={r}>{t(...relationStyle[r].label)}</option>)}
          </select>
        )}
        <button type="button" onClick={resetHighlight} className={cn(control, "flex items-center gap-1.5")}><RotateCcw className="size-4" aria-hidden="true" />{t("Reset", "إعادة الضبط")}</button>
        <button type="button" onClick={() => setPanelOpen(o => !o)} aria-expanded={panelOpen} className={cn(control, "ms-auto flex items-center gap-1.5")}>
          {panelOpen ? <PanelRightClose className="size-4 rtl:-scale-x-100" aria-hidden="true" /> : <PanelRightOpen className="size-4 rtl:-scale-x-100" aria-hidden="true" />}
          <span className="max-sm:sr-only">{panelOpen ? t("Hide details", "إخفاء التفاصيل") : t("Show details", "عرض التفاصيل")}</span>
        </button>
      </div>

      <div className={cn("grid gap-3", panelOpen && "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
        <div className="relative h-[min(72dvh,46rem)] min-h-[26rem] overflow-hidden rounded-2xl border bg-background" style={flowVars} data-testid="roadmap-canvas">
          {level.kind !== "roadmap" && loaded?.status !== "ready" ? (
            <div className="grid size-full place-items-center p-6 text-center text-sm text-muted-foreground">
              {loaded?.status === "error" ? (
                <p role="alert">{t("The knowledge map of this course is not available. It may not be published yet, or you may not have access.", "خريطة المعرفة لهذا المقرر غير متاحة؛ ربما لم تُنشر بعد أو ليس لديك صلاحية الوصول.")}</p>
              ) : <span className="h-10 w-48 animate-pulse rounded-xl bg-muted" aria-label={t("Loading the knowledge map", "جارٍ تحميل خريطة المعرفة")} />}
            </div>
          ) : level.kind === "roadmap" && view === "semester" && !shownRows.length ? (
            <div className="grid size-full place-items-center p-6 text-center">
              <div>
                <p className="font-medium">{t("You have no current enrollment on this curriculum.", "ليس لديك تسجيل حالي في مقررات هذه الخطة.")}</p>
                <button type="button" className="mt-3 rounded-lg border px-3 py-2 text-sm" onClick={() => setView("full")}>{t("Show the full roadmap", "عرض الخريطة الكاملة")}</button>
              </div>
            </div>
          ) : knowledgeGraph && !knowledgeGraph.nodes.length ? (
            <div className="grid size-full place-items-center p-6 text-center text-sm text-muted-foreground">
              {t("No published knowledge is available here yet.", "لا توجد معرفة منشورة هنا بعد.")}
            </div>
          ) : (
            <>
              <ReactFlow
                key={key + view}
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                minZoom={0.15}
                maxZoom={2}
                onPaneClick={() => select(null)}
                // Selection lives in the node buttons (keyboard and pointer); this keeps nodes clickable.
                onNodeClick={() => undefined}
                onMoveEnd={(_, viewport) => viewports.set(key, viewport)}
                proOptions={{ hideAttribution: true }}
                dir={lang === "ar" ? "rtl" : "ltr"}
              >
                <Background gap={22} size={1} />
                <MiniMap pannable zoomable className="!bottom-3 !end-3 max-sm:!hidden" ariaLabel={t("Minimap", "خريطة مصغّرة")} nodeColor={n => n.type === "band" ? "transparent" : (n.data as CourseNodeData).placed?.course.status === "enrolled" ? "var(--color-primary)" : "var(--color-muted-foreground)"} />
                <ZoomControls t={t} />
                <ViewportKeeper levelId={key + view} saved={viewports} ready={nodes.length > 0} focusIds={focusIds} centerId={level.kind === "roadmap" ? shownRows.flatMap(r => r.courses).find(p => p.course.status === "enrolled")?.id : undefined} />
              </ReactFlow>
              <Legend kinds={relations} t={t} open={legendOpen} onToggle={() => setLegendOpen(o => !o)} />
            </>
          )}
        </div>
        {panelOpen ? (
          <aside
            aria-label={t("Details", "التفاصيل")}
            className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:max-h-[62dvh] max-lg:overflow-y-auto max-lg:rounded-t-2xl max-lg:border-t max-lg:shadow-2xl rounded-2xl border bg-card p-5 lg:max-h-[min(72dvh,46rem)] lg:overflow-y-auto"
            data-testid="roadmap-details"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted lg:hidden" aria-hidden="true" />
            <button type="button" className="absolute end-3 top-3 rounded-md p-1 text-muted-foreground hover:bg-muted lg:hidden" onClick={() => setPanelOpen(false)} aria-label={t("Close details", "إغلاق التفاصيل")}><ChevronDown className="size-5" aria-hidden="true" /></button>
            {level.kind === "roadmap" ? (
              selectedPlaced ? <CourseDetails placed={selectedPlaced} roadmap={roadmap} outside={academic.outside.get(selectedPlaced.id) ?? []} onExplore={navigate} lookup={placedById} onSelect={select} />
                : <Hint text={t("Select a course to see its official details, prerequisites and the courses that depend on it.", "اختر مقررًا لعرض بياناته الرسمية ومتطلباته والمقررات التي تعتمد عليه.")} />
            ) : data ? (
              <KnowledgeDetails level={level} structure={data.structure} node={selectedKnowledge} readiness={readinessState} onNavigate={navigate} lang={lang} />
            ) : null}
          </aside>
        ) : null}
      </div>
    </section>
  );
}

function Hint({ text }: { text: string }) {
  return <p className="text-sm text-muted-foreground">{text}</p>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="text-end font-medium">{children}</dd></div>;
}

function CourseDetails({ placed, roadmap, outside, onExplore, lookup, onSelect }: {
  placed: PlacedCourse; roadmap: ReadyRoadmap; outside: string[]; onExplore: (level: Level) => void; lookup: Map<string, PlacedCourse>; onSelect: (id: string) => void;
}) {
  const { t } = useStudent();
  const course = placed.course;
  const group = groupOf(roadmap, course.code);
  const known = (code: string) => [...lookup.values()].find(p => p.course.code.toUpperCase() === code.toUpperCase() && !p.group);
  const [result, setResult] = useState<{ id: string; value: Loaded<ReturnType<typeof bandCounts> & { subs: number }> } | null>(null);
  useEffect(() => {
    const id = course.course_id;
    if (!id) return;
    let live = true;
    api.structure(id).then(
      structure => {
        const concepts = [...structure.lectures.flatMap(l => l.concepts), ...structure.unassigned];
        if (live) setResult({ id, value: { status: "ready", value: { ...bandCounts(concepts), subs: uniqueSubConcepts(structure).length } } });
      },
      error => { if (live) setResult({ id, value: { status: "error", error } }); },
    );
    return () => { live = false; };
  }, [course.course_id]);
  const progress = result && result.id === course.course_id ? result.value : null;
  const hours = [course.lecture != null && `${course.lecture} ${t("lecture", "محاضرة")}`, course.tutorial != null && `${course.tutorial} ${t("tutorial", "تمارين")}`, course.lab != null && `${course.lab} ${t("lab", "معمل")}`].filter(Boolean).join(" · ");
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{t("Course details", "تفاصيل المقرر")}</p>
        <h2 className="mt-1 text-2xl font-semibold leading-tight">{course.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{course.code} · {placed.levelLabel}{placed.term ? ` · ${placed.term}` : ""}</p>
        <span className={cn("mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-medium", course.status === "enrolled" ? "bg-secondary text-secondary-foreground" : course.status === "completed" ? "bg-success-soft text-success-ink" : "bg-muted text-muted-foreground")}>
          {t(...statusCopy[course.status])}
        </span>
      </div>
      <dl className="divide-y border-y">
        <Fact label={t("Type", "النوع")}>{t(...kindCopy[course.kind])}</Fact>
        <Fact label={t("Credit hours", "الساعات المعتمدة")}>{course.credit_hours ?? t("Not stated", "غير محدد")}</Fact>
        {course.contact_hours != null ? <Fact label={t("Contact hours", "ساعات الاتصال")}>{course.contact_hours}</Fact> : null}
        {course.workload != null ? <Fact label={t("Student workload", "عبء الطالب")}>{course.workload}</Fact> : null}
        {hours ? <Fact label={t("Weekly hours", "الساعات الأسبوعية")}>{hours}</Fact> : null}
        {course.academic_record ? <Fact label={t("Academic record", "السجل الأكاديمي")}>{t(...recordCopy[course.academic_record.status])} · {course.academic_record.term}</Fact> : null}
      </dl>
      {course.description ? <p className="text-sm">{course.description}</p> : null}
      {group ? (
        <div>
          <h3 className="text-sm font-semibold">{t("Elective options", "الخيارات المتاحة")}</h3>
          <p className="text-xs text-muted-foreground">{group.select ? t(`Choose ${group.select} of ${group.options.length}.`, `اختر ${group.select} من ${group.options.length}.`) : t("The official study map does not state how many to choose.", "لا تحدد الخطة الرسمية عدد الخيارات المطلوبة.")}</p>
          <ul className="mt-2 grid gap-1 text-sm">
            {group.options.map(o => (
              <li key={o.code} className="flex justify-between gap-2"><span>{o.code} · {o.title}</span><span className={cn("text-xs", o.status === "not_enrolled" ? "text-muted-foreground" : "text-primary")}>{t(...statusCopy[o.status])}</span></li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h3 className="text-sm font-semibold">{t("Official prerequisites", "المتطلبات الرسمية")}</h3>
        {course.prerequisites.length ? (
          <ul className="mt-1 grid gap-1 text-sm">
            {course.prerequisites.map(code => {
              const found = known(code);
              return <li key={code}>{found ? <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => onSelect(found.id)}>{code} · {found.course.title}</button> : <span>{code} <span className="text-xs text-muted-foreground">({t("outside this curriculum", "خارج هذه الخطة")})</span></span>}</li>;
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("None", "لا يوجد")}</p>}
        {outside.length ? <p className="mt-1 text-xs text-muted-foreground">{t("Some prerequisites are not part of this curriculum and are listed without a link.", "بعض المتطلبات ليست ضمن هذه الخطة فتظهر دون رابط.")}</p> : null}
      </div>
      <div>
        <h3 className="text-sm font-semibold">{t("Required for", "مطلوب لـ")}</h3>
        {course.dependents.length ? (
          <ul className="mt-1 grid gap-1 text-sm">
            {course.dependents.map(code => { const found = known(code); return <li key={code}>{found ? <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => onSelect(found.id)}>{code} · {found.course.title}</button> : code}</li>; })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("No course in this curriculum requires it.", "لا يتطلبه أي مقرر في هذه الخطة.")}</p>}
      </div>
      {course.knowledge_map && course.course_id ? (
        <div className="space-y-3 rounded-xl border bg-secondary/40 p-4">
          <h3 className="text-sm font-semibold">{t("Your learning progress", "تقدّمك في التعلّم")}</h3>
          {progress?.status === "ready" ? (
            progress.value.total ? (
              <p className="text-sm">
                {t(`${progress.value.mastered} of ${progress.value.total} concepts mastered`, `${progress.value.mastered} من ${progress.value.total} مفهومًا متقَنًا`)}
                {progress.value.notAssessed ? <span className="block text-xs text-muted-foreground">{t(`${progress.value.notAssessed} not assessed yet`, `${progress.value.notAssessed} لم تُقيَّم بعد`)}</span> : null}
              </p>
            ) : <p className="text-sm text-muted-foreground">{t("No published concepts yet.", "لا توجد مفاهيم منشورة بعد.")}</p>
          ) : progress?.status === "error" ? <p className="text-sm text-muted-foreground">{t("Progress is not available for this course yet.", "التقدّم غير متاح لهذا المقرر بعد.")}</p>
            : <span className="block h-5 w-40 animate-pulse rounded bg-muted" />}
          <button type="button" data-testid="explore-knowledge" onClick={() => onExplore({ kind: "course", code: course.code, courseId: course.course_id!, title: course.title })} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <Sparkles className="size-4" aria-hidden="true" />{t("Explore Knowledge Map", "استكشف خريطة المعرفة")}
          </button>
          <Link href={`/student/courses/${encodeURIComponent(course.course_id)}`} className="block text-center text-sm text-primary underline-offset-2 hover:underline">{t("Open the course", "افتح المقرر")}</Link>
        </div>
      ) : (
        <p className="flex gap-2 rounded-xl border bg-muted/50 p-3 text-sm text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t("Academic information only. The internal knowledge map opens for courses you are currently enrolled in.", "معلومات أكاديمية فقط. تُفتح خريطة المعرفة الداخلية للمقررات المسجَّل فيها حاليًا.")}
        </p>
      )}
    </div>
  );
}

function KnowledgeDetails({ level, structure, node, readiness, onNavigate, lang }: {
  level: Exclude<Level, { kind: "roadmap" }>; structure: LearningStructure; node: KnowledgeNode | null; readiness: Loaded<LearningReadiness> | undefined; onNavigate: (level: Level) => void; lang: Lang;
}) {
  const { t } = useStudent();
  if (!node) {
    const concepts = [...structure.lectures.flatMap(l => l.concepts), ...structure.unassigned];
    const counts = bandCounts(concepts);
    return (
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{level.kind === "course" ? t("Course knowledge map", "خريطة معرفة المقرر") : level.kind === "lecture" ? t("Lecture knowledge map", "خريطة معرفة المحاضرة") : t("Concept knowledge map", "خريطة معرفة المفهوم")}</p>
        <h2 className="text-2xl font-semibold leading-tight">{level.kind === "concept" ? level.conceptTitle : level.kind === "lecture" ? level.lectureTitle : level.title}</h2>
        <p className="text-sm">{t(`${counts.mastered} of ${counts.total} published concepts mastered; ${counts.notAssessed} not assessed yet.`, `${counts.mastered} من ${counts.total} مفهومًا منشورًا متقَن، و${counts.notAssessed} لم تُقيَّم بعد.`)}</p>
        <Hint text={t("Select a node to see its details. Mastery comes from your own practice evidence; missing evidence is shown as Not assessed, never as zero.", "اختر عقدة لعرض تفاصيلها. يأتي الإتقان من أدلة تدرّبك أنت، ويظهر غياب الأدلة بعبارة «لم يُقيَّم بعد» لا بصفر.")} />
      </div>
    );
  }
  if (node.kind === "lecture") {
    return (
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{t("Lecture", "محاضرة")}</p>
        <h2 className="text-2xl font-semibold leading-tight">{node.label[lang]}</h2>
        {node.counts ? <p className="text-sm">{t(`${node.counts.mastered} of ${node.counts.total} concepts mastered`, `${node.counts.mastered} من ${node.counts.total} مفهومًا متقَن`)}</p> : null}
        <button type="button" onClick={() => onNavigate({ kind: "lecture", code: level.code, courseId: level.courseId, title: level.title, lectureKey: node.lectureKey!, lectureTitle: node.label[lang] })} className="flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">{t("Open lecture map", "افتح خريطة المحاضرة")}</button>
        <Link href={`/student/courses/${encodeURIComponent(level.courseId)}/lectures/${encodeURIComponent(node.lectureKey!)}`} className="block text-center text-sm text-primary underline-offset-2 hover:underline">{t("Study this lecture", "ادرس هذه المحاضرة")}</Link>
      </div>
    );
  }
  const state = node.state!;
  const percent = masteryPercent(state);
  const decision = readiness?.status === "ready" ? readiness.value : null;
  const gaps = decision ? prerequisiteGaps(decision) : new Map<string, GapKind>();
  const action = learningAction(level.courseId, state, decision);
  const isSub = node.kind === "sub_concept";
  const sub = isSub ? (state as SubConcept) : null;
  const lectureOf = structure.lectures.find(l => l.concepts.some(c => c.concept_id === state.concept_id));
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{isSub ? t("Sub-concept details", "تفاصيل المفهوم الفرعي") : node.kind === "foundation" ? t("Supporting knowledge", "معرفة داعمة") : t("Concept details", "تفاصيل المفهوم")}</p>
        <h2 className="mt-1 text-2xl font-semibold leading-tight">{node.label[lang]}</h2>
        <span className={cn("mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-medium", state.evidence_band === "mastered" ? "bg-success-soft text-success-ink" : state.evidence_band === "developing" ? "bg-warning-soft text-warning-ink" : "bg-muted text-muted-foreground")}>{t(...bandLabel(state.evidence_band))}</span>
        {sub?.shared ? <p className="mt-2 text-xs text-muted-foreground">{t("Shared by several concepts; its progress counts once.", "مشترك بين عدة مفاهيم، ويُحسب تقدّمه مرة واحدة.")}</p> : null}
      </div>
      <div>
        <p className="text-sm text-muted-foreground">{t("Your mastery", "إتقانك")}</p>
        {percent != null ? (
          <>
            <p className="text-4xl font-semibold text-primary">{percent}%</p>
            <span className="mt-2 block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full bg-primary" style={{ width: `${percent}%` }} /></span>
          </>
        ) : <p className="text-lg font-semibold">{t("Not assessed", "لم يُقيَّم بعد")}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{t(`${state.n_evidence} independent answers recorded`, `${state.n_evidence} إجابة مستقلة مسجَّلة`)}</p>
      </div>
      {!isSub ? (
        <div>
          <h3 className="text-sm font-semibold">{t("Relevant prerequisites", "المتطلبات ذات الصلة")}</h3>
          {readiness?.status === "loading" || !readiness ? <span className="mt-1 block h-5 w-40 animate-pulse rounded bg-muted" /> : null}
          {readiness?.status === "error" ? <p className="text-sm text-muted-foreground">{t("Recommendations are not available right now.", "التوصيات غير متاحة الآن.")}</p> : null}
          {decision ? (
            decision.prerequisites.length ? (
              <ul className="mt-1 grid gap-1 text-sm">
                {decision.prerequisites.map(p => {
                  const gap = gaps.get(p.concept_id);
                  return <li key={p.concept_id} className={cn(gap && gap !== "insufficient_evidence" ? "text-warning-ink" : "")}>{p.label[lang]}{gap ? ` · ${t(...gapLabel(gap))}` : ` · ${t(...bandLabel(p.evidence_band))}`}</li>;
                })}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t("No published prerequisites.", "لا توجد متطلبات منشورة.")}</p>
          ) : null}
          {decision && decision.reason_code !== "prerequisites_strong" ? (
            <div className="mt-3 rounded-xl border border-warning/40 bg-warning-soft p-3 text-sm text-warning-ink">
              <p className="text-xs font-semibold uppercase tracking-[.12em]">{t("Recommended support", "الدعم المقترح")}</p>
              <p className="mt-1">{decision.reason}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      <Link href={action.href} data-testid="learning-action" className="flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">{t(...action.label)}</Link>
      {!isSub && level.kind !== "concept" ? (
        <button type="button" onClick={() => onNavigate({ kind: "concept", code: level.code, courseId: level.courseId, title: level.title, lectureKey: lectureOf?.key ?? null, lectureTitle: lectureOf?.title ?? null, conceptId: state.concept_id, conceptTitle: node.label[lang] })} className="flex min-h-11 w-full items-center justify-center rounded-lg border px-4 text-sm font-medium hover:bg-muted">{t("Explore sub-concepts", "استكشف المفاهيم الفرعية")}</button>
      ) : null}
    </div>
  );
}
