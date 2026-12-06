"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/services/api-client";
import { Button } from "@/components/ui/button";
import { useStudent } from "./context";
import { PageTitle } from "./ui";
import { sortCourses, type CourseSort, type StudentCourseList } from "./course-data";
import { ResumeAction } from "./resume-action";

export function CurrentCourses() {
  const { t, language, date } = useStudent();
  const [data, setData] = useState<StudentCourseList | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sort, setSort] = useState<CourseSort>("name");
  useEffect(() => { let active = true; api.request<StudentCourseList>("/me/courses").then(value => { if (active) { setData(value); setError(false); } }).catch(() => { if (active) setError(true); }); return () => { active = false; }; }, [retry]);
  return <div className="space-y-6 animate-fade-in">
    <PageTitle eyebrow={t("YOUR CLASSROOM", "مساحتك الدراسية")} title={t("My Courses", "مقرراتي")} description={data?.term ? data.term.name[language] : t("Your verified current semester courses.", "مقررات الفصل الدراسي الحالي المعتمد.")} />
    <div className="flex flex-wrap items-center justify-between gap-4"><p>{t("Enrolled courses", "المقررات المسجلة")} <strong>{data?.items.length ?? "—"}</strong></p>
      <label className="flex items-center gap-3 text-sm">{t("Sort by", "ترتيب حسب")}<select className="rounded-lg border bg-card p-3" value={sort} onChange={e => setSort(e.target.value as CourseSort)}><option value="name">{t("Course name", "اسم المقرر")}</option><option value="recent">{t("Recent activity", "النشاط الأخير")}</option><option value="progress">{t("Learning progress", "تقدم التعلم")}</option></select></label></div>
    {error ? <div role="alert">{t("Courses could not be loaded.", "تعذر تحميل المقررات.")} <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button></div> : !data ? <div role="status" aria-label={t("Loading courses", "جارٍ تحميل المقررات")} className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"><div className="h-64 animate-pulse rounded-2xl bg-muted" /></div> : !data.items.length ? <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">{data.term ? t("No current enrollment. Previous courses are available through Roadmap where authorized.", "لا توجد مقررات حالية. المقررات السابقة متاحة عبر خريطة المسار وفق الصلاحيات.") : t("The current academic semester has not been confirmed.", "لم يتم تأكيد الفصل الدراسي الحالي.")}</div> :
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{sortCourses(data.items, sort).map(c => {
      const mastery = c.summary.mastery.value;
      const total = c.summary.coverage.total;
      return <article key={c.id} className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card p-5 shadow-sm transition hover:border-primary/40 hover:shadow-card">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/80 via-primary/30 to-transparent" />
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold text-primary"><bdi dir="ltr">{c.code}</bdi></p>
          <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">{c.published_sessions} {t("published sessions", "جلسات منشورة")}</span>
        </div>
        <h2 className="mt-3 text-xl font-semibold leading-snug tracking-tight">{c.title[language]}</h2>
        <p className="mt-2 min-h-5 text-sm text-muted-foreground">{c.instructors.map(i => i[language]).join(" · ") || t("Instructor details unavailable", "بيانات المدرس غير متاحة")}</p>
        <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-muted/40 p-3">
          <div><p className="text-xs text-muted-foreground">{t("Mastery estimate", "تقدير الإتقان")}</p><p className="mt-1 text-lg font-semibold tabular-nums text-primary">{mastery === null ? "—" : `${Math.round(mastery * 100)}%`}</p></div>
          <div><p className="text-xs text-muted-foreground">{t("Concepts mastered", "مفاهيم متقنة")}</p><p className="mt-1 text-lg font-semibold tabular-nums text-success">{c.summary.mastered_concepts} / {total}</p></div>
        </div>
        {total > 0 ? <progress className="mt-3 h-2 w-full accent-success" aria-label={t("Mastered concepts", "مفاهيم متقنة")} max={total} value={c.summary.mastered_concepts} /> : <p className="mt-3 text-xs text-muted-foreground">{t("No published concepts to assess yet.", "لا توجد مفاهيم منشورة للتقييم بعد.")}</p>}
        <div className="my-4 min-h-10 border-t pt-3 text-xs text-muted-foreground">
          {c.recent_session ? <><span>{t("Recent learning", "آخر تعلم")}: </span><bdi dir="ltr">{c.recent_session.title}</bdi><span className="ms-2">{date(c.recent_session.at, { day: "numeric", month: "short" })}</span></> : t("No recorded recent learning activity.", "لا يوجد نشاط تعلم حديث مسجل.")}
        </div>
        {c.resume && <ResumeAction compact resume={c.resume} t={t} text={value => value[language]} className="mb-3" />}
        <Button asChild variant={c.resume?.status === "available" ? "outline" : "default"} className="mt-auto w-full"><Link href={`/student/courses/${encodeURIComponent(c.id)}`}>{t("View course", "عرض المقرر")}</Link></Button>
      </article>;
    })}</div>}
  </div>;
}
