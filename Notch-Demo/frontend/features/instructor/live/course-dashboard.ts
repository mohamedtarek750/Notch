"use client";

import { useEffect, useState } from "react";
import { api } from "@/services/api-client";
import type { Dashboard } from "@/services/api-types";

/** GET /courses/{id}/dashboard for the selected course (enrolled count, objective mastery, at-risk list). */
export function useCourseDashboard(courseId: string | undefined) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    api.dashboard(courseId).then(d => { if (active) { setData(d); setError(null); } }).catch(e => { if (active) setError(e); });
    return () => { active = false; };
  }, [courseId]);
  return { data, error, loading: !!courseId && !data && !error };
}

/** Mastery from the API is 0–1; the demo screens show whole percentages. */
export const percent = (value: number | undefined) => Math.round((value ?? 0) <= 1 ? (value ?? 0) * 100 : (value ?? 0));

/** Class average of the objectives' mean mastery, as a percentage. */
export const classMastery = (d: Dashboard) => (d.objectives.length ? Math.round(d.objectives.reduce((sum, o) => sum + percent(o.mean_mastery), 0) / d.objectives.length) : 0);

/** D31 reason codes in plain words (stuck, repeated_diagnosis, inactive, not_started). */
export const reasonLabel: Record<string, [string, string]> = {
  stuck: ["Stuck on a concept", "متعثر في مفهوم"],
  repeated_diagnosis: ["Repeated diagnosis on the same concept", "تشخيص متكرر في المفهوم نفسه"],
  inactive: ["Inactive for several days", "غير نشط منذ عدة أيام"],
  not_started: ["Has not started yet", "لم يبدأ بعد"],
};

/** D31: stuck or repeated_diagnosis means at risk; inactive or not_started means watch. */
export const riskOf = (reason: string) => (reason === "stuck" || reason === "repeated_diagnosis" ? "at_risk" : "watch");
