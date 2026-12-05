"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api-client";
import type { Course, Path } from "@/services/api-types";
import { useLiveSession } from "@/features/student/live/workspace";

export type LiveStudentCourse = { course: Course; enrolled: boolean; path: Path | null };

/** Mastery from the API is 0–1; the demo cards show whole percentages. */
export const pct = (value: number | undefined) => Math.round((value ?? 0) <= 1 ? (value ?? 0) * 100 : (value ?? 0));

/** Average mastery over a course's objectives from GET /courses/{id}/path. */
export const pathMastery = (path: Path | null) => {
  const list = path?.objectives?.filter((objective) => objective.assessed !== false && objective.mastery !== undefined) ?? [];
  return list.length ? Math.round(list.reduce((sum, o) => sum + pct(o.mastery), 0) / list.length) : 0;
};

/** Courses visible to the student (GET /courses, all pages) with the learning path of each enrolled one. */
export function useStudentCourses() {
  const { me, setMe } = useLiveSession();
  const [items, setItems] = useState<LiveStudentCourse[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const enrolledIds = me.courses.filter(c => c.access_role === "student").map(c => c.course_id).join(",");
  useEffect(() => {
    let active = true;
    (async () => {
      const courses: Course[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.courses(cursor);
        courses.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      const enrolled = new Set(enrolledIds.split(",").filter(Boolean));
      const rows = await Promise.all(courses.map(async course => ({
        course,
        enrolled: enrolled.has(course.id),
        path: enrolled.has(course.id) ? await api.path(course.id).catch(() => null) : null,
      })));
      if (active) setItems(rows);
    })().catch(e => { if (active) setError(e); });
    return () => { active = false; };
  }, [enrolledIds]);
  const enroll = useCallback(async (courseId: string) => setMe(await api.enroll(courseId)), [setMe]);
  return { items, error, enroll };
}
