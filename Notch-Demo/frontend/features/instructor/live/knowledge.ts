"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api-client";
import type { GraphRelease, Material } from "@/services/api-types";
import { reviewQueue } from "@/services/live-views";

/**
 * Hooks for the Pending Approvals and Graph/Concepts screens (owned by another agent).
 * They only call the contract endpoints and keep no data outside component state.
 */

export async function courseMaterials(courseId: string) {
  const items: Material[] = [];
  let cursor: string | undefined;
  do {
    const result = await api.materials(courseId, cursor);
    items.push(...result.items);
    cursor = result.next_cursor ?? undefined;
  } while (cursor);
  return items;
}

/** Pending evidence pages for a course (derived from GET materials) plus the page-review action. */
export function usePendingPages(courseId: string) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(!!courseId);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    courseMaterials(courseId).then(items => { if (active) { setMaterials(items); setError(null); } })
      .catch(e => { if (active) { setMaterials([]); setError(e); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId, reload]);
  const refresh = useCallback(() => { setLoading(true); setReload(n => n + 1); }, []);
  const decide = useCallback(async (materialId: string, pageId: string, status: "approved" | "quarantined" | "rejected") => {
    await api.reviewPage(courseId, materialId, pageId, { status });
    refresh();
  }, [courseId, refresh]);
  return { pending: reviewQueue(materials), materials, loading, error, refresh, decide };
}

/** Published graph release of a course (409 not_published surfaces as the error). */
export function useGraphRelease(courseId: string) {
  const [graph, setGraph] = useState<GraphRelease | null>(null);
  const [loading, setLoading] = useState(!!courseId);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    api.graph(courseId).then(value => { if (active) { setGraph(value); setError(null); } })
      .catch(e => { if (active) { setGraph(null); setError(e); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId, reload]);
  return { graph, loading, error, refresh: () => { setLoading(true); setReload(n => n + 1); } };
}
