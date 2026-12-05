"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Link2, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { termLabel } from "@/lib/academic-term";
import { adminApi, type GrantResult, type Person, type RelationRow } from "./api";
import { invalidateLookups, useCourseOptions, usePeopleOptions } from "./lookups";
import { useClearNewParam } from "./people";
import { useAdmin } from "./session";
import {
  Confirm, DataTable, FilterSelect, Modal, MultiPicker, Muted, Pagination, StatusBadge, TabPanel, Tabs, Toggle, Toolbar,
  toast, useErrorText, useListState, useResource, type Column,
} from "./ui";

type Tab = "students" | "instructors" | "advisors";

export function EnrollmentsPage() {
  const { t, can } = useAdmin();
  const params = useSearchParams();
  const initial = params.get("tab");
  const [tab, setTab] = useState<Tab>(initial === "instructors" || initial === "advisors" ? initial : "students");
  const openNew = params.get("new") === "1";
  useClearNewParam();
  const tabs = [
    can("admin.enrollments.manage") || can("admin.users.view") ? { value: "students", label: t("Student enrollments") } : null,
    can("admin.enrollments.manage") || can("admin.users.view") ? { value: "instructors", label: t("Teaching assignments") } : null,
    can("admin.advisors.assign") || can("admin.users.view") ? { value: "advisors", label: t("Advisor assignments") } : null,
  ].filter(Boolean) as { value: Tab; label: string }[];
  return <>
    <PageHeader eyebrow={<><Link2 className="size-3.5" aria-hidden="true" />{t("Academic Management")}</>} title={t("Enrollments & Assignments")}
      description={t("Who studies, teaches and advises what. Changes appear in the Student, Instructor and Advisor portals.")} />
    <Tabs value={tab} onChange={value => setTab(value as Tab)} tabs={tabs}>
      <TabPanel value="students"><RelationsTab role="student" openNew={openNew && tab === "students"} /></TabPanel>
      <TabPanel value="instructors"><RelationsTab role="instructor" openNew={openNew && tab === "instructors"} /></TabPanel>
      <TabPanel value="advisors"><AdvisingTab openNew={openNew && tab === "advisors"} initialView={params.get("view") ?? ""} /></TabPanel>
    </Tabs>
  </>;
}

const relationKey = (r: RelationRow) => `${r.user_id}::${r.course.id}`;

function RelationsTab({ role, openNew }: { role: "student" | "instructor"; openNew: boolean }) {
  const { t, pick, num, can, language } = useAdmin();
  const list = useListState({ course_id: "", active: "true" }, "name");
  const load = role === "student" ? adminApi.enrollments : adminApi.teaching;
  const { data, error, loading, reload } = useResource(() => load(list.query), [list.query, role]);
  const courses = useCourseOptions();
  const manage = can("admin.enrollments.manage");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(openNew && manage);
  const [removing, setRemoving] = useState(false);
  const errorText = useErrorText();
  const refresh = () => { invalidateLookups(); setSelected(new Set()); reload(); };

  async function updateFlags(row: RelationRow, canReview: boolean, canPublish: boolean) {
    try { await adminApi.updateTeaching(row.user_id, row.course.id, canReview, canPublish); toast.success(t("Changes saved.")); reload(); }
    catch (e) { toast.error(errorText(e).message); }
  }

  async function removeSelected() {
    const rows = (data?.items ?? []).filter(r => selected.has(relationKey(r)) && r.active);
    try {
      // Removal is per pair, so each selected row is its own request; the backend deactivates and never deletes.
      let removed = 0;
      for (const row of rows) {
        const result = role === "student" ? await adminApi.unenroll([row.user_id], [row.course.id]) : await adminApi.removeTeaching([row.user_id], [row.course.id]);
        removed += result.removed;
      }
      toast.success(t("{n} removed.", { n: num(removed) }));
      refresh();
    } catch (e) { toast.error(errorText(e).message); refresh(); throw e; }
  }

  const path = role === "student" ? "students" : "instructors";
  const columns: Column<RelationRow>[] = [
    { key: "name", header: role === "student" ? t("Student") : t("Instructor"), primary: true, cell: r => <Link className="font-medium hover:text-primary" href={`/admin/${path}/${encodeURIComponent(r.user_id)}`}>{pick(r.name)}</Link> },
    { key: "course", header: t("Course"), cell: r => <Link className="hover:text-primary" href={`/admin/courses/${encodeURIComponent(r.course.id)}`}><span dir="ltr" className="font-mono text-xs">{r.course.code}</span> · {pick(r.course.title)}</Link> },
    { key: "major", header: t("Major"), hideOnMobile: true, cell: r => r.major ? pick(r.major.name) : <Muted>—</Muted> },
    { key: "term", header: t("Term"), hideOnMobile: true, cell: r => r.term ? <span className="whitespace-nowrap">{termLabel(r.term, language)}</span> : <Muted>—</Muted> },
    ...(role === "instructor" ? [
      { key: "review", header: t("Can review"), cell: (r: RelationRow) => <input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={r.can_review} disabled={!manage || !r.active}
        aria-label={`${t("Can review")} — ${pick(r.name)} · ${r.course.code}`} onChange={e => updateFlags(r, e.target.checked, r.can_publish)} /> },
      { key: "publish", header: t("Can publish"), cell: (r: RelationRow) => <input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={r.can_publish} disabled={!manage || !r.active}
        aria-label={`${t("Can publish")} — ${pick(r.name)} · ${r.course.code}`} onChange={e => updateFlags(r, r.can_review, e.target.checked)} /> },
    ] : []),
    { key: "status", header: t("Status"), cell: r => <StatusBadge status={r.active ? "active" : "inactive"} /> },
  ];

  return <section className="rounded-xl border border-border bg-card shadow-card" aria-label={role === "student" ? t("Student enrollments") : t("Teaching assignments")}>
    <Toolbar search={list.search} onSearch={list.setSearch} actions={<>
      {list.active && <Button size="sm" variant="ghost" onClick={list.clear}>{t("Clear filters")}</Button>}
      {can("admin.reports.view") && <Button size="sm" variant="outline" asChild><a href={adminApi.exportUrl(role === "student" ? "enrollments" : "teaching")} download><Download aria-hidden="true" />{t("Export CSV")}</a></Button>}
      {manage && selected.size > 0 && <Button size="sm" variant="outline" onClick={() => setRemoving(true)}><Trash2 aria-hidden="true" />{t("Remove selected ({n})", { n: num(selected.size) })}</Button>}
      {manage && <Button size="sm" onClick={() => setAdding(true)}><Plus aria-hidden="true" />{role === "student" ? t("Enroll students") : t("Assign instructor")}</Button>}
    </>}>
      <FilterSelect label={t("Course")} value={list.filters.course_id} onChange={v => list.setFilter("course_id", v)} options={(courses ?? []).map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}` }))} />
      <FilterSelect label={t("Status")} value={list.filters.active} onChange={v => list.setFilter("active", v)} options={[{ value: "true", label: t("Active") }, { value: "false", label: t("Inactive") }]} />
    </Toolbar>
    {error ? <p role="alert" className="m-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{errorText(error).message} <button className="underline" onClick={reload}>{t("Retry")}</button></p>
      : <DataTable caption={role === "student" ? t("Student enrollments") : t("Teaching assignments")} columns={columns} rows={data?.items ?? []} rowKey={relationKey}
        loading={loading && !data} empty={role === "student" ? t("No enrollments match these filters.") : t("No teaching assignments match these filters.")}
        selected={manage ? selected : undefined} onSelect={manage ? setSelected : undefined} />}
    {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={list.setPage} onPageSize={list.setPageSize} />}
    {adding && <GrantForm role={role} onClose={() => setAdding(false)} onSaved={refresh} />}
    {removing && <Confirm open onOpenChange={setRemoving} onConfirm={removeSelected} destructive confirmLabel={t("Remove")}
      title={t("Remove {n} selected?", { n: num(selected.size) })} description={t("The access is deactivated, not deleted. History and learning records are kept.")} />}
  </section>;
}

function GrantForm({ role, onClose, onSaved }: { role: "student" | "instructor"; onClose: () => void; onSaved: () => void }) {
  const { t, pick, num } = useAdmin();
  const people = usePeopleOptions(role);
  const courses = useCourseOptions();
  const errorText = useErrorText();
  const [userIds, setUserIds] = useState<string[]>([]);
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [canReview, setCanReview] = useState(true);
  const [canPublish, setCanPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [result, setResult] = useState<GrantResult | null>(null);

  async function submit() {
    if (!userIds.length || !courseIds.length || busy) return;
    setBusy(true); setSummary(null);
    try {
      const outcome = role === "student" ? await adminApi.enroll(userIds, courseIds) : await adminApi.assignTeaching(userIds, courseIds, canReview, canPublish);
      setResult(outcome);
      toast.success(t("{n} added.", { n: num(outcome.created + outcome.reactivated) }));
      onSaved();
      if (!outcome.conflicts.length) onClose();
    } catch (e) { setSummary(errorText(e).message); } finally { setBusy(false); }
  }

  return <Modal open onOpenChange={open => !open && !busy && onClose()} wide title={role === "student" ? t("Enroll students") : t("Assign instructor")}
    description={t("Every selected person is given every selected course.")}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{result ? t("Close") : t("Cancel")}</Button>
      <Button onClick={submit} disabled={busy || !userIds.length || !courseIds.length} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <div className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      {result && result.conflicts.length > 0 && <p role="status" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-ink">
        {t("{n} could not be added because they already hold another role in this course.", { n: num(result.conflicts.length) })}
      </p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-1.5"><p className="text-sm font-medium">{role === "student" ? t("Students") : t("Instructors")}</p>
          <MultiPicker label={role === "student" ? t("Students") : t("Instructors")} value={userIds} onChange={setUserIds} loading={!people}
            options={(people ?? []).filter(p => p.status === "active").map(p => ({ value: p.id, label: pick(p.name), detail: p.email ?? p.institution_id ?? undefined }))} /></div>
        <div className="space-y-1.5"><p className="text-sm font-medium">{t("Courses")}</p>
          <MultiPicker label={t("Courses")} value={courseIds} onChange={setCourseIds} loading={!courses}
            options={(courses ?? []).filter(c => c.status === "active").map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}`, detail: c.major ? pick(c.major.name) : undefined }))} /></div>
      </div>
      {role === "instructor" && <div className="grid gap-3 sm:grid-cols-2">
        <Toggle checked={canReview} onChange={setCanReview} label={t("Can review")} description={t("May review generated course material")} />
        <Toggle checked={canPublish} onChange={setCanPublish} label={t("Can publish")} description={t("May publish course material to students")} />
      </div>}
    </div>
  </Modal>;
}

function AdvisingTab({ openNew, initialView }: { openNew: boolean; initialView: string }) {
  const { t, pick, num, can } = useAdmin();
  const list = useListState({ view: initialView === "unassigned" || initialView === "assigned" ? initialView : "", advisor_id: "" }, "name");
  const { data, error, loading, reload } = useResource(() => adminApi.advising(list.query), [list.query]);
  const advisors = usePeopleOptions("advisor");
  const manage = can("admin.advisors.assign");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assigning, setAssigning] = useState(openNew && manage);
  const [removing, setRemoving] = useState(false);
  const errorText = useErrorText();
  const refresh = () => { invalidateLookups(); setSelected(new Set()); reload(); };

  async function removeSelected() {
    const rows = (data?.items ?? []).filter(s => selected.has(s.id));
    try {
      let removed = 0;
      for (const student of rows) for (const advisor of student.advisors ?? []) removed += (await adminApi.removeAdvisor(advisor.id, [student.id])).removed;
      toast.success(t("{n} removed.", { n: num(removed) }));
      refresh();
    } catch (e) { toast.error(errorText(e).message); refresh(); throw e; }
  }

  const columns: Column<Person>[] = [
    { key: "name", header: t("Student"), primary: true, cell: s => <Link className="font-medium hover:text-primary" href={`/admin/students/${encodeURIComponent(s.id)}`}>{pick(s.name)}</Link> },
    { key: "institution", header: t("Institution ID"), hideOnMobile: true, cell: s => s.institution_id ? <span dir="ltr">{s.institution_id}</span> : <Muted>—</Muted> },
    { key: "major", header: t("Major"), cell: s => s.major ? pick(s.major.name) : <Muted>—</Muted> },
    { key: "year", header: t("Academic year"), cell: s => s.academic_year ? num(s.academic_year) : <Muted>—</Muted> },
    { key: "advisor", header: t("Academic Advisor"), cell: s => s.advisors?.length
      ? s.advisors.map(a => <Link key={a.id} className="hover:text-primary" href={`/admin/advisors/${encodeURIComponent(a.id)}`}>{pick(a.name)}</Link>)
      : <Badge tone="warning">{t("Unassigned")}</Badge> },
    { key: "status", header: t("Account status"), cell: s => <StatusBadge status={s.status} /> },
  ];

  return <div className="grid gap-6 xl:grid-cols-[1fr_18rem]">
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={t("Advisor assignments")}>
      <Toolbar search={list.search} onSearch={list.setSearch} actions={<>
        {list.active && <Button size="sm" variant="ghost" onClick={list.clear}>{t("Clear filters")}</Button>}
        {can("admin.reports.view") && <Button size="sm" variant="outline" asChild><a href={adminApi.exportUrl("advising")} download><Download aria-hidden="true" />{t("Export CSV")}</a></Button>}
        {manage && selected.size > 0 && <Button size="sm" variant="outline" onClick={() => setRemoving(true)}><Trash2 aria-hidden="true" />{t("Remove advisor ({n})", { n: num(selected.size) })}</Button>}
        {manage && <Button size="sm" onClick={() => setAssigning(true)}><Plus aria-hidden="true" />{selected.size ? t("Assign advisor to {n}", { n: num(selected.size) }) : t("Assign advisor")}</Button>}
      </>}>
        <FilterSelect label={t("Assignment")} value={list.filters.view} onChange={v => list.setFilter("view", v)} options={[{ value: "assigned", label: t("Assigned") }, { value: "unassigned", label: t("Unassigned") }]} />
        <FilterSelect label={t("Advisor")} value={list.filters.advisor_id} onChange={v => list.setFilter("advisor_id", v)} options={(advisors ?? []).map(a => ({ value: a.id, label: pick(a.name) }))} />
      </Toolbar>
      {error ? <p role="alert" className="m-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{errorText(error).message} <button className="underline" onClick={reload}>{t("Retry")}</button></p>
        : <DataTable caption={t("Advisor assignments")} columns={columns} rows={data?.items ?? []} rowKey={s => s.id} loading={loading && !data}
          empty={t("No students match these filters.")} selected={manage ? selected : undefined} onSelect={manage ? setSelected : undefined} />}
      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={list.setPage} onPageSize={list.setPageSize} />}
    </section>
    <aside className="rounded-xl border border-border bg-card p-4 shadow-card" aria-label={t("Advisor caseload")}>
      <h2 className="mb-3 text-sm font-semibold">{t("Advisor caseload")}</h2>
      {data?.caseloads.length ? <ul className="space-y-2">
        {data.caseloads.map(c => <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
          <Link className="min-w-0 truncate hover:text-primary" href={`/admin/advisors/${encodeURIComponent(c.id)}`}>{pick(c.name)}</Link>
          <span className="tabular-nums text-muted-foreground">{num(c.student_count)}</span>
        </li>)}
      </ul> : <Muted>{t("No advisors yet.")}</Muted>}
    </aside>
    {assigning && <AssignAdvisorForm initialStudents={[...selected]} onClose={() => setAssigning(false)} onSaved={refresh} />}
    {removing && <Confirm open onOpenChange={setRemoving} onConfirm={removeSelected} destructive confirmLabel={t("Remove")}
      title={t("Remove the advisor from {n} students?", { n: num(selected.size) })} description={t("The assignment is deactivated, not deleted. Advising history is kept.")} />}
  </div>;
}

function AssignAdvisorForm({ initialStudents, onClose, onSaved }: { initialStudents: string[]; onClose: () => void; onSaved: () => void }) {
  const { t, pick, num } = useAdmin();
  const advisors = usePeopleOptions("advisor");
  const students = usePeopleOptions("student");
  const errorText = useErrorText();
  const [advisorId, setAdvisorId] = useState<string[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>(initialStudents);
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  async function submit() {
    if (!advisorId.length || !studentIds.length || busy) return;
    setBusy(true); setSummary(null);
    try {
      const result = await adminApi.assignAdvisor(advisorId[0], studentIds, replace);
      toast.success(t("{n} assigned.", { n: num(result.assigned) }));
      onSaved(); onClose();
    } catch (e) { setSummary(errorText(e).message); } finally { setBusy(false); }
  }

  return <Modal open onOpenChange={open => !open && !busy && onClose()} wide title={t("Assign advisor")}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button onClick={submit} disabled={busy || !advisorId.length || !studentIds.length} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <div className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-1.5"><p className="text-sm font-medium">{t("Advisor")}</p>
          <MultiPicker single label={t("Advisor")} value={advisorId} onChange={setAdvisorId} loading={!advisors}
            options={(advisors ?? []).filter(a => a.status === "active").map(a => ({ value: a.id, label: pick(a.name), detail: t("{n} students", { n: num(a.student_count ?? 0) }) }))} /></div>
        <div className="space-y-1.5"><p className="text-sm font-medium">{t("Students")}</p>
          <MultiPicker label={t("Students")} value={studentIds} onChange={setStudentIds} loading={!students}
            options={(students ?? []).filter(s => s.status === "active").map(s => ({ value: s.id, label: pick(s.name), detail: s.advisors?.length ? `${t("Academic Advisor")}: ${s.advisors.map(a => pick(a.name)).join("، ")}` : t("Unassigned") }))} /></div>
      </div>
      <Toggle checked={replace} onChange={setReplace} label={t("Replace current advisor")} description={t("Deactivates the student's existing advisor assignment first.")} />
    </div>
  </Modal>;
}
