"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type FitViewOptions,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./knowledge-model.css";
import { ArrowUp, Maximize2, Minus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { COPY, LEVEL_NAMES, num, pick } from "./copy";
import { DetailsPanel } from "./details-panel";
import { Legend } from "./legend";
import { Breadcrumb, LevelBar } from "./level-bar";
import { ArrowMarkers, LinkEdgeView, type LinkEdge } from "./link-edge";
import { buildView, childrenOf, conceptsUnder, indexModel, levelIndex, neighbourhood, trailTo, type ModelIndex } from "./model";
import { NodeCard, type CardNode } from "./node-card";
import { layoutForView } from "./layout";
import { HIERARCHY_STYLE, REFERENCE_STYLE, stylesFor, type RelationStyle } from "./relations";
import { routeEdges, routeTree } from "./routing";
import { SAMPLE_MODEL } from "./sample-data";
import type { HierarchyNode, KnowledgeModel, Lang, Level } from "./types";

const nodeTypes = { card: NodeCard };
const edgeTypes = { link: LinkEdgeView };

export type KnowledgeModelViewProps = {
  model?: KnowledgeModel;
  lang: Lang;
  /** Shows the "Simulated" label. True while the view runs on sample data. */
  simulated?: boolean;
  /** Relationship styles; by default the registry entries for the types the model uses. */
  styles?: Record<string, RelationStyle>;
  className?: string;
};

export function KnowledgeModelView(props: KnowledgeModelViewProps) {
  return (
    <ReactFlowProvider>
      <KnowledgeModelInner {...props} />
    </ReactFlowProvider>
  );
}

/** Leave room for the legend on the start side when the canvas is wide enough to sit beside it. */
const fitOptions = (lang: Lang, canvasWidth = 1000): FitViewOptions => {
  const side = canvasWidth >= 760 ? "300px" : "24px";
  return {
    padding: lang === "ar" ? { right: side, left: "40px", y: "40px" } : { left: side, right: "40px", y: "40px" },
    maxZoom: 1.1,
  };
};

function tipFor(idx: ModelIndex, item: HierarchyNode, reference: boolean, lang: Lang): string[] {
  const t = (b: { en: string; ar: string }) => pick(b, lang);
  const parent = item.parentId ? idx.byId.get(item.parentId) : undefined;
  const lines = [t(item.name)];
  if (reference) lines.push(`${t(COPY.reference)} · ${t(LEVEL_NAMES[item.level])}${parent ? ` · ${t(parent.name)}` : ""}`);
  else if (item.level === "concept") lines.push(`${t(LEVEL_NAMES.concept)}${parent ? ` · ${t(parent.name)}` : ""}`);
  if (item.level === "concept") {
    if (item.definition) lines.push(t(item.definition));
  } else {
    const kids = childrenOf(idx, item.id).length;
    const concepts = conceptsUnder(idx, item.id).length;
    const kidLabel = item.level === "major" ? COPY.courses : item.level === "course" ? COPY.lectures : COPY.concepts;
    lines.push(item.level === "lecture" ? `${num(concepts, lang)} ${t(COPY.concepts)}` : `${num(kids, lang)} ${t(kidLabel)} · ${num(concepts, lang)} ${t(COPY.concepts)}`);
  }
  return lines;
}

function KnowledgeModelInner({ model = SAMPLE_MODEL, lang, simulated = true, styles: given, className }: KnowledgeModelViewProps) {
  const styles = useMemo(() => given ?? stylesFor(model.relationships.map((r) => r.type)), [given, model]);
  const t = useCallback((b: { en: string; ar: string }) => pick(b, lang), [lang]);
  const rf = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const fit = useCallback(() => fitOptions(lang, canvasRef.current?.clientWidth), [lang]);
  /** A narrow canvas (phones, small windows): the legend starts collapsed. */
  const [compact, setCompact] = useState(false);
  /** Short message for screen readers when the selection or level changes. */
  const [announce, setAnnounce] = useState("");
  const uid = useId().replace(/:/g, "");
  const idx = useMemo(() => indexModel(model), [model]);
  const root = useMemo(() => model.nodes.find((n) => n.level === "major") ?? model.nodes.find((n) => !n.parentId), [model]);
  const [trailIds, setTrailIds] = useState<string[]>(() => (root ? [root.id] : []));
  /** The deepest path visited, so the level bar can step back down. */
  const [memory, setMemory] = useState<string[]>(trailIds);
  /** Expanded items, remembered per open level. */
  const [expandedBy, setExpandedBy] = useState<Record<string, string[]>>({});
  const [selected, setSelected] = useState<string | null>(null);
  /** Camera per open level and language, so going back restores the position.
   *  A stable map that is written on pan/zoom; it is only read when a level mounts. */
  const [cameras] = useState(() => new Map<string, Viewport>());

  const trail = useMemo(() => {
    const path = trailIds.map((id) => idx.byId.get(id)!).filter(Boolean);
    // After new data arrives the remembered path may be gone: start again at the top.
    return path.length && path[0].id === root?.id ? path : root ? [root] : [];
  }, [trailIds, idx, root]);
  const focus = trail.at(-1);
  const frameKey = focus ? `${focus.id}|${lang}` : "";
  const expanded = useMemo(() => new Set(focus ? (expandedBy[focus.id] ?? []) : []), [expandedBy, focus]);

  const view = useMemo(() => (focus ? buildView(idx, { focusId: focus.id, expanded, styles }) : undefined), [idx, focus, expanded, styles]);

  const navigate = useCallback(
    (nodeId: string, select?: string) => {
      if (frameKey) cameras.set(frameKey, rf.getViewport());
      const ids = trailTo(idx, nodeId).map((n) => n.id);
      setTrailIds(ids);
      setMemory((m) => (ids.every((id, i) => m[i] === id) && m.length > ids.length ? m : ids));
      setSelected(select ?? null);
      const item = idx.byId.get(nodeId);
      if (item) setAnnounce(`${pick(COPY.openedNow, lang)}: ${pick(item.name, lang)}, ${pick(LEVEL_NAMES[item.level], lang)}`);
    },
    [frameKey, idx, rf, cameras, lang],
  );
  const goUpTo = (depth: number) => navigate(trailIds[depth], trailIds[depth + 1]);

  const origin = useCallback(
    (nodeId: string) => {
      const item = idx.byId.get(nodeId);
      if (!item) return;
      if (item.parentId) navigate(item.parentId, nodeId);
      else navigate(nodeId);
    },
    [idx, navigate],
  );
  const centerOn = useCallback(
    (viewId: string) => {
      const zoom = rf.getZoom();
      void rf.fitView({ nodes: [{ id: viewId }], duration: 300, minZoom: zoom, maxZoom: zoom });
    },
    [rf],
  );
  const reveal = useCallback(
    (nodeId: string) => {
      if (!view) return;
      const shown = view.nodes.find((n) => n.nodeId === nodeId && !n.reference) ?? view.nodes.find((n) => n.nodeId === nodeId);
      if (shown) {
        setSelected(shown.id);
        centerOn(shown.id);
      } else origin(nodeId);
    },
    [view, origin, centerOn],
  );
  const toggle = useCallback(
    (viewId: string) => {
      if (!focus) return;
      setExpandedBy((m) => {
        const list = m[focus.id] ?? [];
        return { ...m, [focus.id]: list.includes(viewId) ? list.filter((x) => x !== viewId) : [...list, viewId] };
      });
      // Bring the changed level back into view once the new cards are placed.
      requestAnimationFrame(() => requestAnimationFrame(() => void rf.fitView({ ...fit(), duration: 300 })));
    },
    [focus, rf, fit],
  );
  const select = useCallback((viewId: string) => setSelected((s) => (s === viewId ? null : viewId)), []);
  const open = useCallback(
    (viewId: string) => {
      const nodeId = viewId.startsWith("ref:") ? viewId.slice(4) : viewId;
      if (nodeId !== focus?.id) navigate(nodeId);
    },
    [focus, navigate],
  );

  const hasCanvas = Boolean(focus);
  /** Latest fit settings for the resize observer, which is created once. */
  const refit = useRef(() => {});
  useEffect(() => {
    refit.current = () => {
      if (!cameras.has(frameKey)) void rf.fitView(fit());
    };
  }, [cameras, frameKey, rf, fit]);
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width;
      setCompact(next < 760);
      // Mounted inside a hidden tab: fit once the canvas is shown and has a size.
      if (width === 0 && next > 0) requestAnimationFrame(() => refit.current());
      width = next;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasCanvas]);

  const marker = useCallback((key: string) => `km-${uid}-${key}`, [uid]);

  const { nodes, edges, markers } = useMemo(() => {
    if (!view) return { nodes: [] as CardNode[], edges: [] as LinkEdge[], markers: [] };
    const layered = (type: string) => styles[type]?.layered ?? false;
    const rects = layoutForView(idx, view, lang, layered);
    // Hierarchy trunk on the side away from the reference column.
    const routes = new Map([...routeTree(rects, view.tree, lang === "ar" ? "right" : "left"), ...routeEdges(rects, view.links)]);
    const hl = selected && view.nodes.some((n) => n.id === selected) ? neighbourhood(view, selected) : null;
    const nameOf = (viewId: string) => {
      const n = view.nodes.find((x) => x.id === viewId);
      return n ? t(idx.byId.get(n.nodeId)!.name) : "";
    };
    const arrow = lang === "ar" ? "←" : "→";

    const nodes: CardNode[] = view.nodes.map((n) => {
      const r = rects.get(n.id)!;
      const item = idx.byId.get(n.nodeId)!;
      return {
        id: n.id,
        type: "card",
        position: { x: r.x, y: r.y },
        width: r.width,
        height: r.height,
        draggable: false,
        connectable: false,
        selectable: false,
        focusable: false,
        data: {
          label: t(item.name),
          sub: t(LEVEL_NAMES[n.level]),
          level: n.level,
          reference: n.reference,
          referenceLabel: t(COPY.reference),
          focus: n.id === view.focusId,
          lang,
          width: r.width,
          height: r.height,
          state: !hl ? "normal" : n.id === selected ? "selected" : hl.nodes.has(n.id) ? "near" : "dim",
          expandable: n.expandable,
          expanded: n.expanded,
          expandLabel: `${t(n.expanded ? COPY.collapse : COPY.expand)}: ${t(item.name)}`,
          tip: tipFor(idx, item, n.reference, lang),
          onOpen: open,
          onToggle: toggle,
        },
      };
    });

    const edgeState = (id: string): "normal" | "active" | "dim" => (!hl ? "normal" : hl.links.has(id) ? "active" : "dim");
    const edges: LinkEdge[] = [];
    for (const tr of view.tree) {
      const route = routes.get(tr.id);
      if (!route) continue;
      edges.push({
        id: tr.id,
        source: tr.source,
        target: tr.target,
        type: "link",
        selectable: false,
        focusable: false,
        zIndex: 0,
        data: {
          path: route.path,
          mid: route.mid,
          color: HIERARCHY_STYLE.color,
          width: 2,
          count: 1,
          state: edgeState(tr.id),
          tip: `${nameOf(tr.source)} ${arrow} ${nameOf(tr.target)} · ${t(HIERARCHY_STYLE.label)}`,
        },
      });
    }
    for (const l of view.links) {
      const route = routes.get(l.id);
      const style = styles[l.type];
      if (!route || !style) continue;
      const color = l.reference ? REFERENCE_STYLE.color : style.color;
      edges.push({
        id: l.id,
        source: l.source,
        target: l.target,
        type: "link",
        selectable: false,
        focusable: false,
        zIndex: 1,
        data: {
          path: route.path,
          mid: route.mid,
          color,
          dash: l.reference ? REFERENCE_STYLE.dash : style.dash,
          width: l.type === "prerequisite" || l.reference ? 3.5 : 3,
          marker: style.directed ? marker(l.reference ? "reference" : l.type) : undefined,
          count: l.count,
          countText: num(l.count, lang),
          countLabel: `${num(l.count, lang)} ${t(COPY.links)}`,
          state: edgeState(l.id),
          tip: `${nameOf(l.source)} ${style.directed ? arrow : "↔"} ${nameOf(l.target)} · ${t(style.label)}${l.reference ? ` · ${t(REFERENCE_STYLE.label)}` : ""}${l.count > 1 ? ` · ${num(l.count, lang)} ${t(COPY.links)}` : ""}`,
        },
      });
    }
    const markers = [
      ...Object.entries(styles).filter(([, s]) => s.directed).map(([k, s]) => ({ id: marker(k), color: s.color })),
      { id: marker("reference"), color: REFERENCE_STYLE.color },
    ];
    return { nodes, edges, markers };
  }, [view, idx, lang, styles, selected, open, toggle, marker, t]);

  if (!focus || !view) return null;

  const selectedView = selected ? view.nodes.find((n) => n.id === selected) : undefined;
  const panelItem = selectedView ? idx.byId.get(selectedView.nodeId)! : focus;
  const saved = cameras.get(frameKey);
  const live = selectedView ? `${t(COPY.selectedNow)}: ${t(panelItem.name)}, ${t(LEVEL_NAMES[panelItem.level])}` : announce;

  // Depth of a level in the current path; the map may start at a course (no major yet).
  const depthOf = (level: Level) => levelIndex(level) - levelIndex(trail[0].level);
  const reachable = (level: Level) => {
    const i = depthOf(level);
    if (i < 0) return false;
    if (i < trail.length) return true;
    return memory.length > i && trailIds.every((id, k) => memory[k] === id);
  };
  const onLevel = (level: Level) => {
    const i = depthOf(level);
    if (i < 0) return;
    if (i < trail.length - 1) goUpTo(i);
    else if (i >= trail.length && memory.length > i) navigate(memory[i]);
  };

  const controlClass =
    "grid size-10 place-items-center rounded-lg text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

  return (
    <div
      className={`km-root space-y-4 ${className ?? ""}`}
      dir={lang === "ar" ? "rtl" : "ltr"}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected) setSelected(null);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumb trail={trail} lang={lang} onGo={goUpTo} />
        {simulated && (
          <Badge tone="warning" title={t(COPY.simulatedNote)}>
            {t(COPY.simulated)}
          </Badge>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{live}</p>
      <LevelBar current={focus.level} lang={lang} reachable={reachable} onLevel={onLevel} />
      <p className="text-center text-sm text-muted-foreground">{t(COPY.hint)}</p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div ref={canvasRef} className="relative h-[520px] overflow-hidden rounded-2xl border bg-[color:var(--km-canvas)] lg:h-[640px]">
          <ArrowMarkers markers={markers} />
          <div dir="ltr" className="absolute inset-0">
            <ReactFlow
              key={frameKey}
              aria-label={t(COPY.graph)}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={(_, node) => select(node.id)}
              onNodeDoubleClick={(_, node) => open(node.id)}
              onPaneClick={() => setSelected(null)}
              onMoveEnd={(_, vp) => cameras.set(frameKey, vp)}
              onInit={() => {
                // Fit once the canvas has its final size (the first paint can be narrower).
                if (!saved) requestAnimationFrame(() => void rf.fitView(fit()));
              }}
              defaultViewport={saved}
              minZoom={0.2}
              maxZoom={2}
              zoomOnDoubleClick={false}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="var(--km-dot)" />
              <Panel position={lang === "ar" ? "top-left" : "top-right"}>
                <div dir={lang === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-1 rounded-xl border bg-card p-1 shadow-sm">
                  <button type="button" className={controlClass} onClick={() => void rf.zoomIn({ duration: 200 })} aria-label={t(COPY.zoomIn)} title={t(COPY.zoomIn)}>
                    <Plus className="size-5" aria-hidden="true" />
                  </button>
                  <button type="button" className={controlClass} onClick={() => void rf.zoomOut({ duration: 200 })} aria-label={t(COPY.zoomOut)} title={t(COPY.zoomOut)}>
                    <Minus className="size-5" aria-hidden="true" />
                  </button>
                  <button type="button" className={controlClass} onClick={() => void rf.fitView({ ...fit(), duration: 300 })} aria-label={t(COPY.fit)} title={t(COPY.fit)}>
                    <Maximize2 className="size-5" aria-hidden="true" />
                  </button>
                  <button type="button" className={controlClass} disabled={trail.length < 2} onClick={() => goUpTo(trail.length - 2)} aria-label={t(COPY.back)} title={t(COPY.back)}>
                    <ArrowUp className="size-5" aria-hidden="true" />
                  </button>
                </div>
              </Panel>
            </ReactFlow>
          </div>
          <div className="absolute bottom-4 start-4 z-10">
            <Legend key={compact ? "compact" : "wide"} lang={lang} styles={styles} defaultOpen={!compact} />
          </div>
        </div>
        <div className="h-[520px] lg:h-[640px]">
          <DetailsPanel
            key={`${panelItem.id}-${selectedView?.reference ?? false}`}
            idx={idx}
            styles={styles}
            lang={lang}
            item={panelItem}
            waiting={model.waiting}
            reference={selectedView?.reference ?? false}
            isFocus={panelItem.id === focus.id}
            onReveal={reveal}
            onOpen={(id) => navigate(id)}
            onOrigin={origin}
            onClear={selected ? () => setSelected(null) : undefined}
          />
        </div>
      </div>
    </div>
  );
}
