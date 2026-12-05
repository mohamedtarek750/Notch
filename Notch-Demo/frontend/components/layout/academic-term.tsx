"use client";
import { useEffect } from "react";
import { CalendarDays } from "lucide-react";
import { create } from "zustand";
import { termLabel } from "@/lib/academic-term";
import { cn } from "@/lib/utils";
import { api } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import type { AcademicTerm } from "@/services/api-types";

type Language = "en" | "ar";
const CHANGE_EVENT = "notch-academic-term-change";
const CHANNEL = "notch-academic-term";
const REFRESH_MS = 2 * 60 * 1000;

/** The platform's current term, read from GET /academic-terms/current. The backend is the only source:
 *  nothing is cached across visits and nothing is derived from the calendar. */
const useCurrentTerm = create<{ term: AcademicTerm | null; loaded: boolean }>(() => ({ term: null, loaded: false }));
let inflight: Promise<void> | null = null;

function loadCurrentTerm() {
  inflight ??= api.request<{ term: AcademicTerm | null }>("/academic-terms/current")
    .then(result => useCurrentTerm.setState({ term: result.term, loaded: true }))
    .catch(() => useCurrentTerm.setState({ loaded: true }))
    .finally(() => { inflight = null; });
  return inflight;
}

/** Call after an administrator changes the current term: this tab and other open tabs reload it. */
export function announceCurrentTermChange() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage("changed");
    channel.close();
  }
}

/** Read-only top-bar indicator of the platform's current academic term (all four portals, live mode). */
export function CurrentTermBadge({ language }: { language: Language }) {
  const { term, loaded } = useCurrentTerm();
  const live = isLiveMode();
  useEffect(() => {
    if (!live) return;
    const reload = () => { void loadCurrentTerm(); };
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    reload();
    window.addEventListener(CHANGE_EVENT, reload);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", onVisible);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    channel?.addEventListener("message", reload);
    const timer = window.setInterval(reload, REFRESH_MS);
    return () => {
      window.removeEventListener(CHANGE_EVENT, reload);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
      window.clearInterval(timer);
    };
  }, [live]);
  if (!live) return null;
  if (!loaded) return <span aria-hidden="true" className="hidden h-8 w-24 shrink-0 animate-pulse rounded-full bg-muted sm:block" />;
  if (!term) return null;
  const label = termLabel(term, language);
  const prefix = language === "ar" ? "الفصل الدراسي الحالي" : "Current academic term";
  return (
    <span
      role="status"
      aria-label={`${prefix}: ${label}`}
      title={`${prefix}: ${label}`}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-muted/60 px-2.5 text-xs font-semibold text-foreground"
    >
      <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
      <span lang={language}>{label}</span>
    </span>
  );
}

/** Compact label for a course card or table: the term the course belongs to (from the course data). */
export function CourseTermTag({ term, language, className }: { term: AcademicTerm | null | undefined; language: Language; className?: string }) {
  if (!term) return null;
  const label = termLabel(term, language);
  return (
    <span
      className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground", className)}
      title={language === "ar" ? `الفصل الدراسي: ${label}` : `Academic term: ${label}`}
    >
      <CalendarDays className="size-3" aria-hidden="true" />
      <span lang={language}>{label}</span>
    </span>
  );
}
