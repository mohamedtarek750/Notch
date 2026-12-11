"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * Learning Studio layout (Phase 2). Which side panels a learner keeps collapsed is a browser preference only:
 * it is saved per learner in this browser, never sent to the server and never used as a learning signal.
 * Focus Mode is temporary: it hides both side panels until the learner leaves it, and either panel can still
 * be opened inside it, so the tutor stays one click away.
 */
export type SavedLayout = { roadmapCollapsed: boolean; supportCollapsed: boolean };
export type StudioPanel = "roadmap" | "support";
export type FocusPanels = Record<StudioPanel, boolean>;

export const DEFAULT_LAYOUT: SavedLayout = { roadmapCollapsed: false, supportCollapsed: false };
export const FOCUS_CLOSED: FocusPanels = { roadmap: false, support: false };

export const layoutKey = (learnerId: string) => `notch.studio.layout.v1:${learnerId}`;

/** Reads a saved layout; anything unreadable or of the wrong shape falls back to the default. */
export function parseLayout(raw: string | null): SavedLayout {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULT_LAYOUT;
    const { roadmapCollapsed, supportCollapsed } = value as Record<string, unknown>;
    return {
      roadmapCollapsed: typeof roadmapCollapsed === "boolean" ? roadmapCollapsed : false,
      supportCollapsed: typeof supportCollapsed === "boolean" ? supportCollapsed : false,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

/** Which side panels are shown: the saved layout outside Focus Mode, the panels opened inside it otherwise. */
export function openPanels(saved: SavedLayout, focus: boolean, inFocus: FocusPanels): FocusPanels {
  return focus ? inFocus : { roadmap: !saved.roadmapCollapsed, support: !saved.supportCollapsed };
}

/** Toggling a panel inside Focus Mode is temporary; outside it, the change is saved. */
export function togglePanel(saved: SavedLayout, focus: boolean, inFocus: FocusPanels, panel: StudioPanel):
  { saved: SavedLayout; inFocus: FocusPanels } {
  if (focus) return { saved, inFocus: { ...inFocus, [panel]: !inFocus[panel] } };
  const key = panel === "roadmap" ? "roadmapCollapsed" : "supportCollapsed";
  return { saved: { ...saved, [key]: !saved[key] }, inFocus };
}

// Browser storage can be missing or blocked (private windows, strict settings). The in-memory copy keeps the
// layout working for this page view; nothing is lost except persistence.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function readRaw(key: string): string | null {
  try {
    const stored = window.localStorage.getItem(key);
    if (stored !== null) return stored;
  } catch { /* storage unavailable: use the in-memory copy */ }
  return memory.get(key) ?? null;
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => { listeners.delete(notify); window.removeEventListener("storage", notify); };
}

export function useStudioLayout(learnerId: string) {
  const key = layoutKey(learnerId);
  const raw = useSyncExternalStore(subscribe, () => readRaw(key), () => null);
  const saved = useMemo(() => parseLayout(raw), [raw]);
  const save = useCallback((next: SavedLayout) => {
    const value = JSON.stringify(next);
    memory.set(key, value);
    try { window.localStorage.setItem(key, value); } catch { /* keep the in-memory copy */ }
    listeners.forEach(notify => notify());
  }, [key]);
  return { saved, save };
}
