"use client";
import { memo, useState } from "react";
import { Handle, NodeToolbar, Position, type Node, type NodeProps } from "@xyflow/react";
import { BookOpen, ChevronDown, ChevronUp, CirclePlay, GraduationCap, Lightbulb, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Lang, Level } from "./types";

export const LEVEL_ICONS: Record<Level, LucideIcon> = {
  major: GraduationCap,
  course: BookOpen,
  lecture: CirclePlay,
  concept: Lightbulb,
};

export type CardData = {
  label: string;
  sub: string;
  level: Level;
  reference: boolean;
  referenceLabel: string;
  focus: boolean;
  lang: Lang;
  width: number;
  height: number;
  /** Selection state: the chosen card, one of its neighbours, or dimmed. */
  state: "normal" | "selected" | "near" | "dim";
  expandable: boolean;
  expanded: boolean;
  expandLabel: string;
  /** Hover tooltip lines. */
  tip: string[];
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
};
export type CardNode = Node<CardData, "card">;

/** Colour set for each kind of card; reference cards share one orange set. */
export function cardTone(level: Level, reference: boolean) {
  const k = reference ? "ref" : level;
  return {
    background: `var(--km-${k}-bg)`,
    borderColor: `var(--km-${k}-border)`,
    iconColor: level === "major" && !reference ? "var(--km-major-ink)" : `var(--km-${k}-icon)`,
    iconBg: `var(--km-${k}-icon-bg)`,
  };
}

function CardView({ id, data }: NodeProps<CardNode>) {
  const [hover, setHover] = useState(false);
  const Icon = LEVEL_ICONS[data.level];
  const tone = cardTone(data.level, data.reference);
  const major = data.level === "major" && !data.reference;
  const Chevron = data.expanded ? ChevronUp : ChevronDown;
  return (
    <>
      <NodeToolbar isVisible={hover} position={Position.Top} offset={10}>
        <div
          role="tooltip"
          dir={data.lang === "ar" ? "rtl" : "ltr"}
          className="pointer-events-none max-w-72 rounded-xl border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg"
        >
          <p className="font-semibold">{data.tip[0]}</p>
          {data.tip.slice(1).map((line) => (
            <p key={line} className="mt-0.5 text-muted-foreground">{line}</p>
          ))}
        </div>
      </NodeToolbar>
      <div
        dir={data.lang === "ar" ? "rtl" : "ltr"}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        className={cn(
          "flex items-center gap-1 rounded-2xl pe-1.5 shadow-[0_2px_8px_rgb(17_12_36/0.08)] transition-[opacity,box-shadow] duration-150",
          "has-[.km-card-main:focus-visible]:ring-4 has-[.km-card-main:focus-visible]:ring-[color:var(--notch-focus)]",
          data.reference ? "border-2 border-dashed" : "border-2",
          data.focus && data.state !== "selected" && "ring-4 ring-[color:var(--km-lecture-border)]/30",
          data.state === "selected" && "ring-4 ring-[color:var(--km-lecture-border)]",
          data.state === "dim" && "opacity-[0.62]",
        )}
        style={{ width: data.width, height: data.height, background: tone.background, borderColor: tone.borderColor }}
      >
        <Handle type="target" position={Position.Top} isConnectable={false} />
        {/* No onClick: a click (or Enter/Space) bubbles to the graph, which selects the card.
            Enter on a card that is already selected opens its level. */}
        <button
          type="button"
          className="km-card-main flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-2xl ps-3.5 text-start outline-none"
          aria-pressed={data.state === "selected"}
          aria-label={`${data.label}, ${data.sub}${data.reference ? `, ${data.referenceLabel}` : ""}`}
          onFocus={() => setHover(true)}
          onBlur={() => setHover(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && data.state === "selected") {
              e.preventDefault();
              data.onOpen(id);
            }
          }}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: tone.iconBg, color: tone.iconColor }}>
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={cn("line-clamp-2 font-semibold leading-tight", data.level === "concept" ? "text-[13.5px]" : "text-[14.5px]")}
              style={{ color: major ? "var(--km-major-ink)" : "var(--km-node-ink)" }}
            >
              {data.label}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: major ? "rgb(255 255 255 / 0.78)" : "var(--km-node-sub)" }}>
              {data.sub}
              {data.reference && (
                <span className="rounded-full px-1.5 py-px text-[11px] font-semibold" style={{ background: "var(--km-ref-icon-bg)", color: "var(--km-ref-icon)" }}>
                  {data.referenceLabel}
                </span>
              )}
            </span>
          </span>
        </button>
        {data.expandable && (
          <button
            type="button"
            aria-expanded={data.expanded}
            aria-label={data.expandLabel}
            title={data.expandLabel}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggle(id);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="nodrag nopan grid size-9 shrink-0 place-items-center rounded-lg hover:bg-[color-mix(in_srgb,currentColor_14%,transparent)] focus-visible:outline-2 focus-visible:outline-[color:var(--notch-focus)]"
            style={{ color: tone.iconColor }}
          >
            <Chevron className="size-5" aria-hidden="true" />
          </button>
        )}
        <Handle type="source" position={Position.Bottom} isConnectable={false} />
      </div>
    </>
  );
}

export const NodeCard = memo(CardView);
