"use client";
import { useMemo, useState } from "react";
import { BarChart3, Download } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SEMESTERS, termLabel } from "@/lib/academic-term";
import { adminApi } from "./api";
import { SEMESTER_LABEL } from "./courses";
import { BarList, Donut, Trend } from "./charts";
import { useCatalog, useCourseOptions, useTerms } from "./lookups";
import { useAdmin } from "./session";
import { FilterSelect, Kpi, LoadState, Panel, useResource } from "./ui";

const DATASETS = ["students", "instructors", "advisors", "courses", "enrollments", "teaching", "advising"] as const;
const DATASET_LABEL: Record<(typeof DATASETS)[number], string> = {
  students: "Students", instructors: "Instructors", advisors: "Advisors", courses: "Courses",
  enrollments: "Student enrollments", teaching: "Teaching assignments", advising: "Advisor assignments",
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function ReportsPage() {
  const { t, pick, num, language } = useAdmin();
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [filters, setFilters] = useState({ faculty_id: "", major_id: "", course_id: "", year: "", semester: "" });
  const query = useMemo(() => ({ from, to, ...filters }), [from, to, filters]);
  const { data, error, loading, reload } = useResource(() => adminApi.reports(query), [query]);
  const catalog = useCatalog();
  const courses = useCourseOptions();
  const terms = useTerms();
  const set = (key: keyof typeof filters) => (value: string) => setFilters(f => ({ ...f, [key]: value, ...(key === "faculty_id" ? { major_id: "" } : {}) }));
  const majors = (catalog?.faculties ?? []).flatMap(f => f.majors).filter(m => !filters.faculty_id || m.faculty_id === filters.faculty_id);
  const sum = (key: "total" | "active" | "inactive" | "no_account") => data ? data.users.roles.student[key] + data.users.roles.instructor[key] + data.users.roles.advisor[key] : 0;

  return <>
    <PageHeader eyebrow={<><BarChart3 className="size-3.5" aria-hidden="true" />{t("System Management")}</>} title={t("Reports")}
      description={t("Figures computed from the live database for the chosen period and filters.")} />
    <section className="mb-6 rounded-xl border border-border bg-card p-4 shadow-card" aria-label={t("Filters")}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">{t("From")}
          <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground" /></label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">{t("To")}
          <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground" /></label>
        <FilterSelect label={t("Faculty")} value={filters.faculty_id} onChange={set("faculty_id")} options={(catalog?.faculties ?? []).map(f => ({ value: f.id, label: pick(f.name) }))} />
        <FilterSelect label={t("Major")} value={filters.major_id} onChange={set("major_id")} options={majors.map(m => ({ value: m.id, label: pick(m.name) }))} />
        <FilterSelect label={t("Course")} value={filters.course_id} onChange={set("course_id")} options={(courses ?? []).map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}` }))} />
        <FilterSelect label={t("Academic year")} value={filters.year} onChange={set("year")} options={[...new Set((terms ?? []).map(term => term.year))].sort((a, b) => b - a).map(y => ({ value: String(y), label: String(y) }))} />
        <FilterSelect label={t("Semester")} value={filters.semester} onChange={set("semester")} options={SEMESTERS.map(sem => ({ value: sem, label: t(SEMESTER_LABEL[sem]) }))} />
      </div>
    </section>
    <LoadState error={error} loading={loading && !data} onRetry={reload} skeleton={<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>}>
      {data && <div className="space-y-8" aria-busy={loading}>
        <section aria-labelledby="report-users" className="space-y-4">
          <h2 id="report-users" className="text-lg font-semibold">{t("User reports")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label={t("Total users")} value={num(sum("total"))} icon={BarChart3} tone="brand" />
            <Kpi label={t("Active")} value={num(sum("active"))} icon={BarChart3} tone="success" />
            <Kpi label={t("Inactive")} value={num(sum("inactive"))} icon={BarChart3} tone={sum("inactive") ? "warning" : "neutral"} />
            <Kpi label={t("No login")} value={num(sum("no_account"))} icon={BarChart3} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t("Users by role")}><Donut caption={t("Users by role")} data={[
              { label: t("Students"), value: data.users.roles.student.total },
              { label: t("Instructors"), value: data.users.roles.instructor.total },
              { label: t("Advisors"), value: data.users.roles.advisor.total },
            ]} /></Panel>
            <Panel title={t("Accounts created per month")} description={t("From the audit log (account.create events).")}>
              <Trend caption={t("Accounts created per month")} data={data.users.account_creations.map(m => ({ label: m.month, value: m.count }))} />
            </Panel>
          </div>
        </section>

        <section aria-labelledby="report-academic" className="space-y-4">
          <h2 id="report-academic" className="text-lg font-semibold">{t("Academic reports")}</h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t("Students by major")}><BarList horizontal caption={t("Students by major")} data={data.academic.students_by_major.map(m => ({ label: m.name ? pick(m.name) : t("No major on file"), value: m.count }))} /></Panel>
            <Panel title={t("Enrollments by course")}><BarList caption={t("Enrollments by course")} data={data.academic.enrollments_by_course.map(c => ({ label: c.code, value: c.count }))} /></Panel>
            <Panel title={t("Courses by term")}><BarList caption={t("Courses by term")} data={data.academic.courses_by_term.map(c => ({ label: c.term ? termLabel(c.term, language) : t("No term"), value: c.count }))} /></Panel>
            <Panel title={t("Enrollment activity")} description={t("Enrollments granted in the period, from the audit log.")}>
              <Trend caption={t("Enrollment activity")} data={data.academic.enrollment_trend.map(d => ({ label: d.day, value: d.count }))} />
            </Panel>
            <Panel title={t("Academic records")}><BarList caption={t("Academic records")} data={Object.entries(data.academic.academic_records).map(([status, count]) => ({ label: t(status.charAt(0).toUpperCase() + status.slice(1)), value: count }))} /></Panel>
          </div>
        </section>

        <section aria-labelledby="report-staff" className="space-y-4">
          <h2 id="report-staff" className="text-lg font-semibold">{t("Instructor and advisor reports")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label={t("Teaching assignments")} value={num(data.instructors.teaching_assignments)} icon={BarChart3} tone="brand" />
            <Kpi label={t("Courses without instructors")} value={num(data.instructors.courses_without_instructors)} icon={BarChart3} tone={data.instructors.courses_without_instructors ? "danger" : "neutral"} />
            <Kpi label={t("Students with an advisor")} value={num(data.advisors.assigned_students)} icon={BarChart3} tone="success" />
            <Kpi label={t("Students without advisors")} value={num(data.advisors.unassigned_students)} icon={BarChart3} tone={data.advisors.unassigned_students ? "warning" : "neutral"} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t("Students per instructor")}><BarList horizontal caption={t("Students per instructor")} data={data.instructors.students_per_instructor.map(i => ({ label: i.name ? pick(i.name) : i.id, value: i.count }))} /></Panel>
            <Panel title={t("Advisor caseload")}><BarList horizontal caption={t("Advisor caseload")} data={data.advisors.caseload.map(a => ({ label: pick(a.name), value: a.count }))} /></Panel>
          </div>
        </section>

        <section aria-labelledby="report-learning" className="space-y-4">
          <h2 id="report-learning" className="text-lg font-semibold">{t("Learning activity")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label={t("Active learners")} value={num(data.learning.active_learners)} icon={BarChart3} tone="brand" />
            <Kpi label={t("Answers submitted")} value={num(data.learning.answers_submitted)} icon={BarChart3} />
            <Kpi label={t("Answer accuracy")} value={data.learning.accuracy == null ? "—" : `${num(Math.round(data.learning.accuracy * 100))}%`} icon={BarChart3} />
            <Kpi label={t("Tutor requests")} value={num(data.learning.tutor_requests)} icon={BarChart3} hint={t("{n} completed", { n: num(data.learning.tutor_completed) })} />
          </div>
          <p className="text-sm text-muted-foreground">{t("{consented} of {enrolled} enrolled learners have given learning-data consent. Figures only count consented activity.", { consented: num(data.learning.consented_learners), enrolled: num(data.learning.enrolled_learners) })}</p>
        </section>

        <Panel title={t("Export data")} description={t("CSV files of the current records. Exports are written to the activity log.")}>
          <div className="flex flex-wrap gap-2">
            {DATASETS.map(dataset => <Button key={dataset} variant="outline" size="sm" asChild>
              <a href={adminApi.exportUrl(dataset)} download><Download aria-hidden="true" />{t(DATASET_LABEL[dataset])}</a>
            </Button>)}
          </div>
        </Panel>
      </div>}
    </LoadState>
  </>;
}
