"use client";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Background,
  Panel,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Expand, Lightbulb, Maximize2, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { FIT_VIEW, NODE_FONT_PX, NODE_H, NODE_W, type EdgeSpec, type Lang } from "./model";

export type Selection = { kind: "node" | "edge"; id: string } | null;
export type CanvasNode = { id: string; label: string; rejected?: boolean };
type ConceptData = { label: string; rejected: boolean; selected: boolean; near: boolean; focused: boolean; lang: Lang };
type ConceptFlowNode = Node<ConceptData, "concept">;

/** Light canvas palette copied from the reference graph's surface and node controls. */
const themeVars = {
  "--xy-background-color": "#f5f8fd",
  "--xy-controls-button-background-color": "#ffffff",
  "--xy-controls-button-background-color-hover": "#edf3fa",
  "--xy-controls-button-color": "#24354b",
  "--xy-controls-button-color-hover": "#24354b",
  "--xy-controls-button-border-color": "#d6e1ee",
  "--xy-controls-box-shadow": "none",
  "--xy-minimap-background-color": "#ffffff",
  "--xy-minimap-mask-background-color": "rgba(36, 53, 75, 0.18)",
  "--xy-minimap-mask-stroke-color": "#237b53",
  "--xy-minimap-mask-stroke-width": "2",
  "--xy-minimap-node-background-color": "#237b53",
  "--xy-minimap-node-stroke-color": "transparent",
  "--xy-attribution-background-color": "transparent",
} as CSSProperties;

const ConceptNode = memo(function ConceptNode({ data }: NodeProps<ConceptFlowNode>) {
  return (
    <div
      data-testid="graph-node"
      data-state={data.rejected ? "rejected" : data.selected ? "selected" : "normal"}
      className={cn(
        "flex items-center gap-2.5 rounded-xl border border-[#237b53] bg-white px-3 py-1 text-start text-slate-900 shadow-[0_2px_6px_rgba(15,23,42,0.12)] transition-[opacity,outline] duration-150",
        data.selected && "outline outline-2 outline-[#237b53]",
        data.rejected && "border-dashed border-danger text-muted-foreground opacity-60",
      )}
      style={{
        width: NODE_W,
        height: NODE_H,
        fontSize: NODE_FONT_PX,
        opacity: data.rejected ? (data.focused && !data.near ? 0.22 : 0.6) : data.focused && !data.near ? 0.36 : 1,
      }}
      title={data.label}
      dir={data.lang === "ar" ? "rtl" : "ltr"}
      lang={data.lang}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} className="!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent" />
      <Lightbulb aria-hidden="true" className="size-5 shrink-0 text-[#237b53]" strokeWidth={1.8} />
      <span className="grid min-w-0 gap-0.5">
        <small className="text-[11px] leading-3 text-[#237b53]">{data.lang === "ar" ? "مفهوم" : "Concept"}</small>
        <strong className="line-clamp-2 break-words font-semibold leading-[1.15]">{data.label}</strong>
      </span>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="!size-1 !min-h-0 !min-w-0 !border-0 !bg-transparent" />
    </div>
  );
}, (a, b) => (Object.keys(a.data) as (keyof ConceptData)[]).every(k => a.data[k] === b.data[k]));
const nodeTypes = { concept: ConceptNode };

function CanvasControls({ canvasRef, lang }: { canvasRef: { current: HTMLDivElement | null }; lang: Lang }) {
  const flow = useReactFlow();
  const zoom = useStore(s => s.transform[2]);
  const buttonClass = "grid size-10 place-items-center rounded-lg border border-[#d6e1ee] bg-white text-slate-700 transition-colors hover:bg-[#edf3fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#237b53]";
  const copy = lang === "ar"
    ? { out: "تصغير", in: "تكبير", fit: "ملاءمة الرسم", full: "ملء الشاشة" }
    : { out: "Zoom out", in: "Zoom in", fit: "Fit graph", full: "Fullscreen" };
  return (
    <Panel position="bottom-right" className="!m-3 !flex !items-center !gap-2">
      <button type="button" className={buttonClass} aria-label={copy.out} title={copy.out} onClick={() => void flow.zoomOut()}><Minus size={16} /></button>
      <output className="min-w-12 text-center text-sm font-medium tabular-nums text-slate-700" aria-live="off">{Math.round(zoom * 100)}%</output>
      <button type="button" className={buttonClass} aria-label={copy.in} title={copy.in} onClick={() => void flow.zoomIn()}><Plus size={16} /></button>
      <button type="button" className={buttonClass} aria-label={copy.fit} title={copy.fit} onClick={() => void flow.fitView({ ...FIT_VIEW, duration: 250 })}><Maximize2 size={15} /></button>
      <button type="button" className={buttonClass} aria-label={copy.full} title={copy.full} onClick={() => void canvasRef.current?.requestFullscreen()}><Expand size={15} /></button>
    </Panel>
  );
}

export type CanvasRequest = { kind: "fit" } | { kind: "focus"; id: string };

/**
 * Runs "Fit to view" / focus requests, and refits when the canvas changes size (window resize,
 * layout shift) unless the reader has panned or zoomed since the last fit.
 */
function ViewportController({ request, positions, userMovedRef }: { request: { n: number; value: CanvasRequest } | null; positions: Record<string, { x: number; y: number }>; userMovedRef: { current: boolean } }) {
  const flow = useReactFlow();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  useEffect(() => {
    if (width && height && !userMovedRef.current) void flow.fitView(FIT_VIEW);
  }, [width, height, flow, userMovedRef]);
  useEffect(() => {
    if (!request) return;
    const { value } = request;
    if (value.kind === "fit") {
      userMovedRef.current = false;
      void flow.fitView({ ...FIT_VIEW, duration: 250 });
    } else {
      const p = positions[value.id];
      if (p) void flow.setCenter(p.x + NODE_W / 2, p.y + NODE_H / 2, { zoom: 1.1, duration: 300 });
    }
  }, [request, positions, flow, userMovedRef]);
  return null;
}

/**
 * React Flow drawing of a concept graph. Positions come from the caller's layered layout (fixed,
 * not draggable); nodes are memoised and node objects are reused while unchanged.
 */
export function GraphCanvas({
  nodes,
  edges,
  positions,
  selection,
  near,
  onSelect,
  request,
  lang,
  label,
}: {
  nodes: CanvasNode[];
  edges: EdgeSpec[];
  positions: Record<string, { x: number; y: number }>;
  selection: Selection;
  near: Set<string>;
  onSelect: (selection: Selection) => void;
  request: { n: number; value: CanvasRequest } | null;
  lang: Lang;
  label: string;
}) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const focusNear = useMemo(() => {
    if (!hoveredNodeId) return near;
    return new Set([hoveredNodeId, ...edges.flatMap(e => e.source === hoveredNodeId ? [e.target] : e.target === hoveredNodeId ? [e.source] : [])]);
  }, [hoveredNodeId, edges, near]);
  const focused = focusNear.size > 0;
  const flowNodes = useMemo(() => nodes.filter(n => positions[n.id]).map<ConceptFlowNode>(n => ({
    id: n.id,
    type: "concept",
    position: positions[n.id],
    width: NODE_W,
    height: NODE_H,
    ariaLabel: n.label,
    data: { label: n.label, rejected: !!n.rejected, selected: selection?.kind === "node" && selection.id === n.id, near: focusNear.has(n.id), focused, lang },
  })), [nodes, positions, selection, focusNear, focused, lang]);

  const flowEdges = useMemo<Edge[]>(() => edges.map(e => {
    const chosen = selection?.kind === "edge" && selection.id === e.id;
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      type: "default",
      interactionWidth: 16,
      markerEnd: { type: e.marker === "arrow" ? MarkerType.Arrow : MarkerType.ArrowClosed, color: e.stroke, width: 18, height: 18 },
      style: {
        stroke: e.stroke,
        strokeDasharray: e.dash,
        strokeWidth: chosen ? 3.2 : 1.6,
        opacity: focused && !(hoveredNodeId ? e.source === hoveredNodeId || e.target === hoveredNodeId : selection?.kind === "edge" ? selection.id === e.id : selection?.kind === "node" ? e.source === selection.id || e.target === selection.id : true) ? Math.min(e.opacity, 0.19) : e.opacity,
      },
      zIndex: chosen ? 1 : 0,
    };
  }), [edges, selection, focused, hoveredNodeId]);

  const userMovedRef = useRef(false);
  return (
    <div ref={canvasRef} dir="ltr" className="h-[clamp(340px,55vh,580px)] w-full overflow-hidden border border-[#c4d2e1] bg-[#f5f8fd] lg:h-[clamp(560px,68vh,680px)]" role="group" aria-label={label} data-testid="graph-canvas">
      <ReactFlowProvider>
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => onSelect({ kind: "node", id: node.id })}
          onNodeMouseEnter={(_, node) => setHoveredNodeId(node.id)}
          onNodeMouseLeave={() => setHoveredNodeId(null)}
          onEdgeClick={(_, edge) => onSelect({ kind: "edge", id: edge.id })}
          onPaneClick={() => onSelect(null)}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          onMoveStart={event => { if (event) userMovedRef.current = true; }}
          fitView
          fitViewOptions={FIT_VIEW}
          style={themeVars}
          minZoom={0.05}
          maxZoom={2}
        >
          <Background gap={18} size={1} color="#d6e1ee" />
          <CanvasControls canvasRef={canvasRef} lang={lang} />
          <ViewportController request={request} positions={positions} userMovedRef={userMovedRef} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
