"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpen, Download, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SEMESTERS, termLabel } from "@/lib/academic-term";
import { adminApi, type CourseDetail, type CourseRow, type Semester } from "./api";
import { invalidateLookups, useCatalog, useCourseOptions, usePeopleOptions, useTerms } from "./lookups";
import { useClearNewParam } from "./people";
import { useAdmin } from "./session";
import {
  DataTable, Field, FilterSelect, Modal, MultiPicker, Muted, Pagination, SelectInput, StatusBadge, TextArea, TextInput, Toggle, Toolbar,
  toast, useErrorText, useListState, useResource, type Column,
} from "./ui";

export function CoursesPage() {
  const { t, pick, num, can, language } = useAdmin();
  const params = useSearchParams();
  const list = useListState({ faculty_id: "", major_id: params.get("major_id") ?? "", year: "", semester: "", status: "", instructor: params.get("instructor") ?? "" }, "code");
  const { data, error, loading, reload } = useResource(() => adminApi.courses(list.query), [list.query]);
  const [creating, setCreating] = useState(params.get("new") === "1" && can("admin.courses.manage"));
  const catalog = useCatalog();
  const terms = useTerms();
  const errorText = useErrorText();
  useClearNewParam();
  const majors = useMemo(() => (catalog?.faculties ?? []).flatMap(f => f.majors).filter(m => !list.filters.faculty_id || m.faculty_id === list.filters.faculty_id), [catalog, list.filters.faculty_id]);
  const years = useMemo(() => [...new Set((terms ?? []).map(term => term.year))].sort((a, b) => b - a), [terms]);
  const columns: Column<CourseRow>[] = [
    { key: "code", header: t("Course code"), sortKey: "code", cell: c => <span dir="ltr" className="font-mono text-xs font-semibold">{c.code}</span> },
    { key: "title", header: t("Course name"), sortKey: "title", primary: true, cell: c => <Link href={`/admin/courses/${encodeURIComponent(c.id)}`} className="font-medium hover:text-primary">{pick(c.title)}</Link> },
    { key: "faculty", header: t("Faculty"), hideOnMobile: true, cell: c => c.faculty ? pick(c.faculty.name) : <Muted>—</Muted> },
    { key: "major", header: t("Department / Major"), cell: c => c.major ? pick(c.major.name) : <Muted>—</Muted> },
    { key: "hours", header: t("Credit hours"), sortKey: "credit_hours", cell: c => c.credit_hours != null ? <span className="tabular-nums">{num(c.credit_hours)}</span> : <Muted>—</Muted> },
    { key: "term", header: t("Academic term"), sortKey: "term", cell: c => c.term ? <span className="whitespace-nowrap">{termLabel(c.term, language)}</span> : <Muted>—</Muted> },
    { key: "instructors", header: t("Assigned instructors"), cell: c => c.instructors.length ? c.instructors.map(i => pick(i.name)).join("، ") : <Badge tone="warning">{t("No instructor")}</Badge> },
    { key: "students", header: t("Enrolled students"), sortKey: "students", cell: c => <span className="tabular-nums">{num(c.student_count)}</span> },
    { key: "status", header: t("Course status"), sortKey: "status", cell: c => <StatusBadge status={c.status} /> },
  ];
  return <>
    <PageHeader eyebrow={<><BookOpen className="size-3.5" aria-hidden="true" />{t("Academic Management")}</>} title={t("Courses")}
      description={t("Administrative course management. Teaching content stays in the Instructor Portal.")}
      actions={<>
        {can("admin.reports.view") && <Button variant="outline" asChild><a href={adminApi.exportUrl("courses")} download><Download aria-hidden="true" />{t("Export CSV")}</a></Button>}
        {can("admin.courses.manage") && <Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t("Create course")}</Button>}
      </>} />
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={t("Courses")}>
      <Toolbar search={list.search} onSearch={list.setSearch} actions={list.active && <Button size="sm" variant="ghost" onClick={list.clear}>{t("Clear filters")}</Button>}>
        <FilterSelect label={t("Faculty")} value={list.filters.faculty_id} onChange={v => { list.setFilter("faculty_id", v); list.setFilter("major_id", ""); }} options={(catalog?.faculties ?? []).map(f => ({ value: f.id, label: pick(f.name) }))} />
        <FilterSelect label={t("Major")} value={list.filters.major_id} onChange={v => list.setFilter("major_id", v)} options={majors.map(m => ({ value: m.id, label: pick(m.name) }))} />
        <FilterSelect label={t("Academic year")} value={list.filters.year} onChange={v => list.setFilter("year", v)} options={years.map(y => ({ value: String(y), label: String(y) }))} />
        <FilterSelect label={t("Semester")} value={list.filters.semester} onChange={v => list.setFilter("semester", v)} options={SEMESTERS.map(sem => ({ value: sem, label: t(SEMESTER_LABEL[sem]) }))} />
        <FilterSelect label={t("Instructor")} value={list.filters.instructor} onChange={v => list.setFilter("instructor", v)} options={[{ value: "none", label: t("No instructor") }]} />
        <FilterSelect label={t("Status")} value={list.filters.status} onChange={v => list.setFilter("status", v)} options={[{ value: "active", label: t("Active") }, { value: "archived", label: t("Archived") }]} />
      </Toolbar>
      {error ? <p role="alert" className="m-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{errorText(error).message} <button className="underline" onClick={reload}>{t("Retry")}</button></p>
        : <DataTable caption={t("Courses")} columns={columns} rows={data?.items ?? []} rowKey={c => c.id} loading={loading && !data} empty={t("No courses match these filters.")} sort={list.sort} onSort={list.toggleSort} />}
      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={list.setPage} onPageSize={list.setPageSize} />}
    </section>
    {creating && <CourseForm open={creating} onOpenChange={setCreating} onSaved={() => { invalidateLookups(); reload(); }} />}
  </>;
}

export const SEMESTER_LABEL: Record<Semester, string> = { fall: "Fall", spring: "Spring", summer: "Summer" };

/** Create or edit a catalog course (the same record the Student and Instructor portals read). */
export function CourseForm({ open, onOpenChange, onSaved, course }: { open: boolean; onOpenChange: (open: boolean) => void; onSaved: (course: CourseDetail) => void; course?: CourseDetail }) {
  const { t, pick, num, language } = useAdmin();
  const editing = !!course;
  const catalog = useCatalog(open);
  const terms = useTerms(open);
  const courses = useCourseOptions(open);
  const instructors = usePeopleOptions("instructor", open && !editing);
  const errorText = useErrorText();
  const [v, setV] = useState({
    code: course?.code ?? "", title_en: course?.title.en ?? "", title_ar: course?.title.ar ?? "",
    description_en: course?.description?.en ?? "", description_ar: course?.description?.ar ?? "",
    faculty_id: course?.faculty?.id ?? "", major_id: course?.major?.id ?? "", credit_hours: course?.credit_hours != null ? String(course.credit_hours) : "",
    level: course?.level != null ? String(course.level) : "", status: course?.status ?? "active",
    year: course?.term ? String(course.term.year) : "", semester: (course?.term?.semester ?? "") as Semester | "",
  });
  const [confirmMove, setConfirmMove] = useState(false);
  const [openEnrollment, setOpenEnrollment] = useState<boolean | null>(course ? course.open_enrollment : null);
  const [prerequisites, setPrerequisites] = useState<string[]>(course?.prerequisites.map(p => p.id) ?? []);
  const [instructorIds, setInstructorIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV(x => ({ ...x, [key]: e.target.value }));
  const majors = (catalog?.faculties ?? []).flatMap(f => f.majors).filter(m => m.status === "active" && (!v.faculty_id || m.faculty_id === v.faculty_id));
  // Year and semester choose one of the terms an administrator created under Academic Terms.
  const usableTerms = (terms ?? []).filter(term => term.status !== "archived" || term.id === course?.term?.id);
  const termYears = [...new Set(usableTerms.map(term => term.year))].sort((a, b) => b - a);
  const chosenTerm = usableTerms.find(term => String(term.year) === v.year && term.semester === v.semester);
  const moving = editing && !!course?.term && !!chosenTerm && chosenTerm.id !== course.term.id;
  const needsConfirm = moving && (course?.student_count ?? 0) > 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!/^[A-Za-z]{2,6}[0-9][0-9A-Za-z]{0,6}$/.test(v.code.trim())) next.code = t("Code like CET351");
    if (!v.title_en.trim()) next.title = t("This field is required.");
    if (!v.year) next.year = t("Choose the academic year.");
    if (!v.semester) next.semester = t("Choose the semester.");
    else if (v.year && !chosenTerm) next.term = t("This academic term does not exist yet. Create it under Academic Terms first.");
    if (needsConfirm && !confirmMove) next.confirm = t("Confirm the move to continue.");
    setErrors(next);
    if (Object.keys(next).length || busy) return;
    setBusy(true); setSummary(null);
    const body: Record<string, unknown> = {
      code: v.code.trim(), title: { en: v.title_en.trim(), ar: v.title_ar.trim() },
      description: v.description_en.trim() || v.description_ar.trim() ? { en: v.description_en.trim(), ar: v.description_ar.trim() } : null,
      major_id: v.major_id, credit_hours: v.credit_hours ? Number(v.credit_hours) : null, level: v.level ? Number(v.level) : null,
      status: v.status, prerequisites, term_id: chosenTerm?.id,
      ...(needsConfirm ? { confirm_term_change: true } : {}),
      ...(openEnrollment !== null ? { open_enrollment: openEnrollment } : {}),
      ...(!editing && instructorIds.length ? { instructor_ids: instructorIds } : {}),
    };
    try {
      const saved = editing ? await adminApi.updateCourse(course!.id, body) : await adminApi.createCourse(body);
      toast.success(editing ? t("Changes saved.") : t("Course created."));
      onSaved(saved); onOpenChange(false);
    } catch (e) { const text = errorText(e); setErrors(text.fields); setSummary(text.message); } finally { setBusy(false); }
  }

  return <Modal open={open} onOpenChange={next => !busy && onOpenChange(next)} title={editing ? t("Edit course") : t("Create course")} wide
    footer={<><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{t("Cancel")}</Button>
      <Button type="submit" form="course-form" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : editing ? t("Save changes") : t("Create course")}</Button></>}>
    <form id="course-form" onSubmit={submit} noValidate className="space-y-5">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("Course code")} required error={errors.code} hint={t("Code like CET351")}>{p => <TextInput {...p} dir="ltr" value={v.code} onChange={set("code")} />}</Field>
        <Field label={t("Course name (English)")} required error={errors.title} className="sm:col-span-2">{p => <TextInput {...p} value={v.title_en} onChange={set("title_en")} />}</Field>
        <Field label={t("Course name (Arabic)")} className="sm:col-span-3">{p => <TextInput {...p} dir="rtl" lang="ar" value={v.title_ar} onChange={set("title_ar")} />}</Field>
        <Field label={t("Description (English)")} className="sm:col-span-3 lg:col-span-3">{p => <TextArea {...p} value={v.description_en} onChange={set("description_en")} />}</Field>
        <Field label={t("Description (Arabic)")} className="sm:col-span-3">{p => <TextArea {...p} dir="rtl" lang="ar" value={v.description_ar} onChange={set("description_ar")} />}</Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("Faculty")}>{p => <SelectInput {...p} value={v.faculty_id} onChange={e => setV(x => ({ ...x, faculty_id: e.target.value, major_id: "" }))} placeholder={t("Not set")} options={(catalog?.faculties ?? []).filter(f => f.status === "active").map(f => ({ value: f.id, label: pick(f.name) }))} />}</Field>
        <Field label={t("Department / Major")} error={errors.major_id}>{p => <SelectInput {...p} value={v.major_id} onChange={set("major_id")} placeholder={t("Not set")} options={majors.map(m => ({ value: m.id, label: pick(m.name) }))} />}</Field>
        <Field label={t("Academic year")} required error={errors.year}>{p => <SelectInput {...p} value={v.year} onChange={set("year")} placeholder={terms ? t("Choose a year") : t("Loading") + "…"}
          options={termYears.map(y => ({ value: String(y), label: String(y) }))} />}</Field>
        <Field label={t("Semester")} required error={errors.semester ?? errors.term}>{p => <select {...p} value={v.semester} onChange={set("semester")}
          className="min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-danger">
          <option value="">{t("Choose a semester")}</option>
          {SEMESTERS.map(sem => {
            const exists = usableTerms.some(term => term.semester === sem && String(term.year) === v.year);
            return <option key={sem} value={sem} disabled={!!v.year && !exists}>{t(SEMESTER_LABEL[sem])}{v.year && !exists ? ` — ${t("not created")}` : ""}</option>;
          })}
        </select>}</Field>
        <Field label={t("Credit hours")} error={errors.credit_hours}>{p => <SelectInput {...p} value={v.credit_hours} onChange={set("credit_hours")} placeholder={t("Not set")} options={[0, 1, 2, 3, 4, 5, 6].map(n => ({ value: String(n), label: num(n) }))} />}</Field>
        <Field label={t("Academic level")} error={errors.level}>{p => <SelectInput {...p} value={v.level} onChange={set("level")} placeholder={t("Not set")} options={[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: t("Level {n}", { n: num(n) }) }))} />}</Field>
        <Field label={t("Course status")}>{p => <SelectInput {...p} value={v.status} onChange={set("status")} options={[{ value: "active", label: t("Active") }, { value: "archived", label: t("Archived") }]} />}</Field>
      </div>
      {terms && !termYears.length && <p role="status" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-ink">
        {t("No academic terms exist yet. Create one under Academic Terms first.")} <a className="font-medium underline" href="/admin/academic-terms">{t("Academic Terms")}</a></p>}
      {chosenTerm && <p className="text-sm text-muted-foreground">{t("This course belongs to {term}.", { term: termLabel(chosenTerm, language) })}</p>}
      {needsConfirm && <div className="space-y-1">
        <Toggle checked={confirmMove} onChange={setConfirmMove} label={t("Move this course to {term}", { term: termLabel(chosenTerm!, language) })}
          description={t("{n} students are enrolled. Their enrollments, grades and progress are kept; only the course's term changes.", { n: num(course!.student_count) })} />
        {errors.confirm && <p className="text-xs font-medium text-danger-ink">{errors.confirm}</p>}
      </div>}
      <Toggle checked={openEnrollment ?? false} onChange={setOpenEnrollment} label={t("Open enrollment")} description={t("Students may enroll themselves")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-1.5"><p className="text-sm font-medium">{t("Prerequisites")}</p>
          {errors.prerequisites && <p className="text-xs font-medium text-danger-ink">{errors.prerequisites}</p>}
          <MultiPicker label={t("Prerequisites")} value={prerequisites} onChange={setPrerequisites} loading={!courses}
            options={(courses ?? []).filter(c => c.id !== course?.id).map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}` }))} /></div>
        {!editing && <div className="space-y-1.5"><p className="text-sm font-medium">{t("Assigned instructors")}</p>
          <MultiPicker label={t("Assigned instructors")} value={instructorIds} onChange={setInstructorIds} loading={!instructors}
            options={(instructors ?? []).filter(i => i.status === "active").map(i => ({ value: i.id, label: pick(i.name), detail: i.email ?? undefined }))} /></div>}
      </div>
    </form>
  </Modal>;
}
