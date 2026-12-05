"use client";
import { ChevronDown } from "lucide-react";
import { COPY, LEVEL_NAMES, pick } from "./copy";
import { LEVEL_ICONS, cardTone } from "./node-card";
import { legendItems, type RelationStyle } from "./relations";
import { LEVELS, type Lang } from "./types";

/** Starts open; on a narrow canvas the parent passes defaultOpen={false} so it does not cover the graph. */
export function Legend({ lang, styles, defaultOpen = true }: { lang: Lang; styles: Record<string, RelationStyle>; defaultOpen?: boolean }) {
  const lines = legendItems(styles);
  const cards = [...LEVELS.map((level) => ({ level, reference: false })), { level: "concept" as const, reference: true }];
  return (
    <details open={defaultOpen} className="group w-60 rounded-2xl border bg-card/95 text-[13px] shadow-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {pick(COPY.legend, lang)}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-3 pb-3">
        <ul className="grid gap-1.5">
          {cards.map(({ level, reference }) => {
            const tone = cardTone(level, reference);
            const Icon = LEVEL_ICONS[level];
            return (
              <li key={`${level}-${reference}`} className="flex items-center gap-2.5">
                <span
                  className={`grid h-5 w-9 place-items-center rounded-md border-2 ${reference ? "border-dashed" : ""}`}
                  style={{ background: tone.background, borderColor: tone.borderColor, color: tone.iconColor }}
                >
                  <Icon className="size-3" aria-hidden="true" />
                </span>
                {reference ? pick(COPY.reference, lang) : pick(LEVEL_NAMES[level], lang)}
              </li>
            );
          })}
        </ul>
        <ul className="mt-2.5 grid gap-1.5 border-t pt-2.5">
          {lines.map((l) => (
            <li key={l.key} className="flex items-center gap-2.5">
              <svg width="36" height="14" viewBox="0 0 36 14" aria-hidden="true" className="shrink-0 rtl:-scale-x-100">
                <line
                  x1="2"
                  y1="7"
                  x2={l.arrow ? 24 : 34}
                  y2="7"
                  stroke={l.color}
                  strokeWidth={l.key === "hierarchy" ? 2 : 3.5}
                  strokeDasharray={l.dash}
                  strokeLinecap="round"
                />
                {l.arrow && <path d="M22,1 L35,7 L22,13 L25,7 Z" style={{ fill: l.color }} />}
              </svg>
              {pick(l.label, lang)}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
