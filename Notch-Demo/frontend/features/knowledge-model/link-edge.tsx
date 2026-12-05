"use client";
import { memo } from "react";
import { EdgeLabelRenderer, type Edge, type EdgeProps } from "@xyflow/react";
import type { Pt } from "./routing";

export type LinkData = {
  path: string;
  mid: Pt;
  color: string;
  dash?: string;
  width: number;
  /** Marker id for the arrowhead, or undefined for none. */
  marker?: string;
  count: number;
  /** The count as shown, in the reader's digits. */
  countText?: string;
  countLabel?: string;
  /** Selection state: a link of the chosen card is drawn heavier; others fade a little. */
  state: "normal" | "active" | "dim";
  /** Hover text, e.g. "Matrix Multiplication → Perceptron · Prerequisite". */
  tip?: string;
};
export type LinkEdge = Edge<LinkData, "link">;

function LinkView({ data }: EdgeProps<LinkEdge>) {
  if (!data) return null;
  return (
    <>
      {/* Wide transparent stroke behind the line makes it easy to hover. */}
      <path d={data.path} fill="none" stroke="transparent" strokeWidth={16} className="pointer-events-auto">
        {data.tip && <title>{data.tip}</title>}
      </path>
      <path
        d={data.path}
        fill="none"
        stroke={data.color}
        strokeWidth={data.state === "active" ? data.width + 1.5 : data.width}
        opacity={data.state === "dim" ? 0.5 : 1}
        style={{ transition: "opacity 150ms, stroke-width 150ms" }}
        strokeDasharray={data.dash}
        strokeLinecap="round"
        strokeLinejoin="round"
        markerEnd={data.marker ? `url(#${data.marker})` : undefined}
      />
      {data.count > 1 && (
        <EdgeLabelRenderer>
          <span
            className="km-edge-label rounded-full border-2 bg-card px-2 py-0.5 text-xs font-bold tabular-nums"
            style={{ transform: `translate(-50%, -50%) translate(${data.mid.x}px, ${data.mid.y}px)`, borderColor: data.color, color: "var(--km-node-ink)", opacity: data.state === "dim" ? 0.45 : 1 }}
            title={data.countLabel}
          >
            {data.countText ?? data.count}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const LinkEdgeView = memo(LinkView);

/** Arrowheads, one per colour. Drawn in user space so they stay large at any line width. */
export function ArrowMarkers({ markers }: { markers: { id: string; color: string }[] }) {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        {markers.map((m) => (
          <marker key={m.id} id={m.id} viewBox="0 0 20 20" refX="18" refY="10" markerWidth="18" markerHeight="18" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M1,2 L19,10 L1,18 L5,10 Z" style={{ fill: m.color }} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}
