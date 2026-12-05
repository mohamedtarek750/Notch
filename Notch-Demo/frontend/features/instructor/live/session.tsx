"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/services/api-client";
import type { Course, Me } from "@/services/api-types";
import { courseAccess } from "@/services/live-views";

export type LiveCourse = { id: string; code: string; title: Course["title"]; can_review: boolean; can_publish: boolean; term: Course["term"] };
type LiveSession = {
  me: Me;
  courses: LiveCourse[];
  course: LiveCourse | undefined;
  setCourseId: (id: string) => void;
  signOut: () => Promise<void>;
};
const Context = createContext<LiveSession | null>(null);

/** The signed-in instructor and the course the portal works on, or null in demo mode. */
export function useInstructorLive() {
  return useContext(Context);
}

export function useRequiredLive() {
  const session = useContext(Context);
  if (!session) throw new Error("The live instructor session is unavailable.");
  return session;
}

async function allCourses() {
  const items: Course[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.courses(cursor);
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return items;
}

/** Loads /me and the taught courses; unauthenticated visitors go to /login. */
export function InstructorLiveProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<{ me: Me; courses: LiveCourse[] } | null>(null);
  const [failure, setFailure] = useState<"role" | "error" | null>(null);
  const [courseId, setCourseId] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      const me = await api.me();
      if (me.role !== "instructor") { if (active) setFailure("role"); return; }
      const access = courseAccess(me, "instructor");
      const catalog = await allCourses();
      const courses = access.map(a => {
        const c = catalog.find(x => x.id === a.course_id);
        return { id: a.course_id, code: c?.code ?? a.course_id, title: c?.title ?? { en: a.course_id, ar: a.course_id }, can_review: a.can_review, can_publish: a.can_publish, term: c?.term ?? null };
      });
      if (active) { setState({ me, courses }); setCourseId(id => id || courses[0]?.id || ""); }
    })().catch(e => {
      if (!active) return;
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
      else setFailure("error");
    });
    return () => { active = false; };
  }, [router]);

  if (failure) return <main className="mx-auto max-w-xl p-8"><p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-danger-ink">
    {failure === "role" ? "This area is for instructors." : "Your account could not be loaded. Check the connection and reload."}{" "}
    <Link href="/login" className="underline">Sign in</Link></p></main>;
  if (!state) return <div className="min-h-dvh bg-background p-8"><p role="status" className="sr-only">Loading your account…</p><div className="h-12 w-48 animate-pulse rounded-xl bg-muted" /></div>;
  const value: LiveSession = {
    ...state,
    course: state.courses.find(c => c.id === courseId),
    setCourseId,
    signOut: async () => { await api.logout(); setState(null); window.location.replace("/login"); },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
