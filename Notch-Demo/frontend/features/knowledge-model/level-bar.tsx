"use client";
import { ChevronRight, House } from "lucide-react";
import { cn } from "@/lib/utils";
import { COPY, LEVEL_PLURALS, pick } from "./copy";
import { LEVEL_ICONS } from "./node-card";
import { LEVELS, type HierarchyNode, type Lang, type Level } from "./types";

/** Breadcrumb of the current path: Knowledge Model > major > course > ... */
export function Breadcrumb({ trail, lang, onGo }: { trail: HierarchyNode[]; lang: Lang; onGo: (depth: number) => void }) {
  return (
    <nav aria-label={pick(COPY.breadcrumb, lang)}>
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <House className="size-4" aria-hidden="true" />
          <span>{pick(COPY.title, lang)}</span>
        </li>
        {trail.map((n, i) => (
          <li key={n.id} className="flex items-center gap-1.5">
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            {i === trail.length - 1 ? (
              <span aria-current="page" className="font-medium text-foreground">{pick(n.name, lang)}</span>
            ) : (
              <button type="button" onClick={() => onGo(i)} className="rounded font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                {pick(n.name, lang)}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Majors > Courses > Lectures > Concepts. The current level is filled.
 * Levels above go back up the path; a deeper level is available when the
 * remembered path continues below the current item.
 */
export function LevelBar({
  current,
  lang,
  reachable,
  onLevel,
}: {
  current: Level;
  lang: Lang;
  reachable: (level: Level) => boolean;
  onLevel: (level: Level) => void;
}) {
  return (
    <nav aria-label={pick(COPY.levels, lang)}>
      <ol className="flex flex-wrap items-center justify-center gap-2">
        {LEVELS.map((level, i) => {
          const Icon = LEVEL_ICONS[level];
          const active = level === current;
          const enabled = active || reachable(level);
          return (
            <li key={level} className="flex items-center gap-2">
              {i > 0 && <ChevronRight className="size-4 text-muted-foreground max-sm:hidden rtl:rotate-180" aria-hidden="true" />}
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                disabled={!enabled}
                onClick={() => onLevel(level)}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-full border px-5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-transparent bg-[color:var(--km-major-bg)] text-white shadow-sm"
                    : enabled
                      ? "bg-card text-foreground hover:bg-muted"
                      : "bg-muted/40 text-muted-foreground opacity-70",
                )}
              >
                <Icon className="size-4.5" aria-hidden="true" />
                {pick(LEVEL_PLURALS[level], lang)}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
