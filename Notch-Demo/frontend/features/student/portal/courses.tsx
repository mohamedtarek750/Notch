"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { courses } from "./data";
import { useStudent } from "./context";
import { CourseCard, LiveCourseCard, PageTitle } from "./ui";
import { isLiveMode } from "@/services/api-mode";
import { useStudentCourses } from "./live-data";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { CurrentCourses } from "./current-courses";
const fixtureVisible = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE === "1";
function FixtureCourseLink() { return fixtureVisible && <Link href="/student/courses/fixture-classification" className="mb-6 block rounded-xl border border-brand/30 bg-brand-soft p-4 text-sm text-foreground"><strong>CET351 · Classification outcomes</strong><span className="mt-1 block text-muted-foreground">Synthetic preview lecture · Explore the personalized learning journey</span></Link>; }
export function StudentCourses() {
  return isLiveMode() ? <CurrentCourses /> : <DemoStudentCourses />;
}

function DemoStudentCourses() {
  const { t } = useStudent();
  const [query, setQuery] = useState("");
  const filtered = courses.filter((c) =>
    `${c.title.join(" ")} ${c.code} ${c.instructor.join(" ")}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="animate-fade-in">
      <PageTitle
        eyebrow={t("YOUR CLASSROOM", "مساحتك الدراسية")}
        title={t("Room to grow.", "مساحة للنمو.")}
        description={t(
          "Five courses. New perspectives. One connected learning journey.",
          "خمسة مقررات وآفاق جديدة ورحلة تعلّم مترابطة.",
        )}
      />
      <FixtureCourseLink />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="font-medium">
          {t("Enrolled courses", "المقررات المسجلة")}{" "}
          <span className="ms-2 rounded-full bg-secondary px-2.5 py-1 text-sm text-primary">
            {courses.length}
          </span>
        </p>
        <label className="flex w-full items-center gap-2 rounded-lg border bg-card px-3 sm:max-w-sm">
          <Search className="size-4 text-muted-foreground" aria-hidden="true" />
          <input
            className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
            aria-label={t("Search courses", "البحث في المقررات")}
            placeholder={t(
              "Search by course, code, or instructor",
              "ابحث بالمقرر أو الرمز أو المدرّس",
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((c) => (
          <CourseCard key={c.id} course={c} />
        ))}
      </div>
      {!filtered.length && (
        <div className="rounded-xl border bg-card p-10 text-center">
          <h2 className="text-xl font-semibold">
            {t("No matching courses", "لا توجد مقررات مطابقة")}
          </h2>
          <p className="my-3 text-muted-foreground">
            {t(
              "Try a course name or clear your search to see all five courses.",
              "جرّب اسم مقرر أو امسح البحث لعرض المقررات الخمسة.",
            )}
          </p>
          <Button variant="outline" onClick={() => setQuery("")}>
            {t("Clear search", "مسح البحث")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Live mode: the same page with the courses from GET /courses (enrolled first, then open enrollment). */
export function LiveStudentCourses() {
  const { t } = useStudent();
  const { items, error, enroll } = useStudentCourses();
  const [query, setQuery] = useState("");
  const rows = (items ?? []).filter((r) => `${r.course.title.en} ${r.course.title.ar} ${r.course.code ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.enrolled) - Number(a.enrolled));
  const enrolled = (items ?? []).filter((r) => r.enrolled).length;
  return (
    <div className="animate-fade-in">
      <PageTitle
        eyebrow={t("YOUR CLASSROOM", "مساحتك الدراسية")}
        title={t("Room to grow.", "مساحة للنمو.")}
        description={t("Your courses, and the ones open for enrollment.", "مقرراتك والمقررات المتاحة للتسجيل.")}
      />
      <FixtureCourseLink />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="font-medium">
          {t("Enrolled courses", "المقررات المسجلة")}{" "}
          <span className="ms-2 rounded-full bg-secondary px-2.5 py-1 text-sm text-primary">{items ? enrolled : "…"}</span>
        </p>
        <label className="flex w-full items-center gap-2 rounded-lg border bg-card px-3 sm:max-w-sm">
          <Search className="size-4 text-muted-foreground" aria-hidden="true" />
          <input className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label={t("Search courses", "البحث في المقررات")} placeholder={t("Search by course or code", "ابحث بالمقرر أو الرمز")} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {error ? <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-ink">{t("Courses could not be loaded. Check the connection and reload.", "تعذّر تحميل المقررات. تحقّق من الاتصال وأعد التحميل.")}</p> : null}
      {!items && !error ? <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"><div className="h-56 animate-pulse rounded-xl bg-muted" /></div> : null}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => <LiveCourseCard key={r.course.id} row={r} onEnroll={enroll} />)}
      </div>
      {items && !rows.length && (
        <div className="rounded-xl border bg-card p-10 text-center">
          <h2 className="text-xl font-semibold">{t("No matching courses", "لا توجد مقررات مطابقة")}</h2>
          <Button className="mt-3" variant="outline" onClick={() => setQuery("")}>{t("Clear search", "مسح البحث")}</Button>
        </div>
      )}
    </div>
  );
}
