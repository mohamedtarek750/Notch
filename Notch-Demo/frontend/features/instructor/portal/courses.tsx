"use client";

import { useMemo, useState, type ReactNode } from "react";
import { BookOpen, Search } from "lucide-react";
import { CurrentTermBadge } from "@/components/layout/academic-term";
import { Button } from "@/components/ui/button";
import { useInstructorLive, useRequiredLive } from "@/features/instructor/live/session";
import { useInstructor } from "./context";
import { InstructorCourseCard, InstructorSwitcher, LiveCourseCard } from "./ui";

type SortKey = "name" | "code";
type Translate = (en: string, ar: string) => string;

export function InstructorCourses() {
  return useInstructorLive() ? <LiveInstructorCourses /> : <DemoInstructorCourses />;
}

function CoursesHero({ t, count, term, action }: { t: Translate; count: number; term?: ReactNode; action?: ReactNode }) {
  return <section className="relative isolate mb-6 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-secondary via-card to-primary/10 px-5 py-5 shadow-card sm:px-7 sm:py-6" aria-labelledby="instructor-courses-title">
    <svg aria-hidden="true" className="pointer-events-none absolute -end-8 -top-12 -z-10 h-48 w-72 text-primary/10 sm:h-56 sm:w-96" viewBox="0 0 400 240" fill="none">
      <path d="M-20 145C45 85 102 85 162 132s116 59 181 11 87-46 126-16v130H-20V145Z" fill="currentColor" />
      <path d="M-20 176c69-45 119-42 178 3s119 44 177-1 89-43 134-13" stroke="currentColor" strokeWidth="2" />
    </svg>
    <div className="relative flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[.16em] text-primary">{t("YOUR TEACHING SPACE", "مساحة التدريس الخاصة بك")}</p>
        <h1 id="instructor-courses-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("My Courses", "مقرراتي")}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Your assigned courses, together in one place to plan teaching and follow learning.", "كل مقرراتك المعيّنة في مساحة واحدة لإدارة التدريس ومتابعة التعلّم.")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-9 items-center gap-2 rounded-full border border-border/80 bg-card/80 px-3 text-sm font-medium"><BookOpen className="size-4 text-primary" aria-hidden="true" />{count} {t("courses", "مقررات")}</span>
        {term}
        {action}
      </div>
    </div>
  </section>;
}

function CourseControls({ t, count, query, onQuery, sort, onSort, teacher }: { t: Translate; count: number; query: string; onQuery: (value: string) => void; sort: SortKey; onSort: (value: SortKey) => void; teacher?: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span className="font-semibold">{t("Assigned courses", "المقررات المعيّنة")}</span><span className="rounded-full bg-secondary px-2.5 py-1 font-semibold tabular-nums text-secondary-foreground">{count}</span>{teacher && <span className="text-muted-foreground">{teacher}</span>}</div>
    <div className="flex w-full flex-wrap gap-2 sm:w-auto">
      <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input className="min-h-11 w-full rounded-lg border border-input bg-card px-3 ps-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("Search courses", "البحث في المقررات")} placeholder={t("Search name or course code", "ابحث بالاسم أو الرمز")} value={query} onChange={event => onQuery(event.target.value)} /></label>
      <label className="sr-only" htmlFor="instructor-courses-sort">{t("Sort courses", "ترتيب المقررات")}</label>
      <select id="instructor-courses-sort" className="min-h-11 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" value={sort} onChange={event => onSort(event.target.value as SortKey)}><option value="name">{t("Course name", "اسم المقرر")}</option><option value="code">{t("Course code", "رمز المقرر")}</option></select>
    </div>
  </div>;
}

function CourseResults({ t, count, clear }: { t: Translate; count: number; clear: () => void }) {
  return <div className="rounded-2xl border border-dashed bg-card px-5 py-10 text-center sm:px-10">
    <h2 className="text-xl font-semibold">{count ? t("No matching courses", "لا توجد مقررات مطابقة") : t("No courses assigned yet", "لا توجد مقررات معيّنة بعد")}</h2>
    <p className="my-3 text-sm text-muted-foreground">{count ? t("Try another name or course code, or clear your search.", "جرّب اسماً أو رمزاً آخر، أو امسح البحث.") : t("Courses assigned to you will appear here.", "ستظهر هنا المقررات المعيّنة لك.")}</p>
    {count > 0 && <Button variant="outline" onClick={clear}>{t("Clear search", "مسح البحث")}</Button>}
  </div>;
}

function DemoInstructorCourses() {
  const { t, assigned } = useInstructor();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const filtered = useMemo(() => assigned.filter(c => `${c.title.join(" ")} ${c.code}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => (sort === "code" ? a.code.localeCompare(b.code) : t(a.title).localeCompare(t(b.title)))), [assigned, query, sort, t]);
  return <div className="mx-auto max-w-[1440px] animate-fade-in">
    <CoursesHero t={(en, ar) => t([en, ar])} count={assigned.length} action={<InstructorSwitcher />} />
    <CourseControls t={(en, ar) => t([en, ar])} count={assigned.length} query={query} onQuery={setQuery} sort={sort} onSort={setSort} />
    {filtered.length ? <div className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(course => <InstructorCourseCard key={course.id} course={course} />)}</div> : <CourseResults t={(en, ar) => t([en, ar])} count={assigned.length} clear={() => setQuery("")} />}
  </div>;
}

function LiveInstructorCourses() {
  const { t, language } = useInstructor();
  const { courses, me } = useRequiredLive();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const filtered = useMemo(() => courses.filter(c => `${c.title.en} ${c.title.ar} ${c.code}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => (sort === "code" ? a.code.localeCompare(b.code) : a.title[language].localeCompare(b.title[language]))), [courses, language, query, sort]);
  const currentTerm = courses.find(course => course.term?.is_current)?.term;
  return <div className="mx-auto max-w-[1440px] animate-fade-in">
    <CoursesHero t={t} count={courses.length} term={currentTerm ? <CurrentTermBadge language={language} /> : undefined} />
    <CourseControls t={t} count={courses.length} query={query} onQuery={setQuery} sort={sort} onSort={setSort} teacher={me.name[language]} />
    {filtered.length ? <div className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(course => <LiveCourseCard key={course.id} course={course} />)}</div> : <CourseResults t={t} count={courses.length} clear={() => setQuery("")} />}
  </div>;
}
