"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { termLabel } from "@/lib/academic-term";
import { adminApi, type CourseDetail, type RosterEntry } from "./api";
import { CourseForm } from "./courses";
import { ActivityList } from "./dashboard";
import { invalidateLookups, usePeopleOptions } from "./lookups";
import { useAdmin } from "./session";
import { Confirm, DataTable, Definition, LoadState, Modal, MultiPicker, Muted, Panel, StatusBadge, TabPanel, Tabs, Toggle, toast, useErrorText, useResource, type Column } from "./ui";

export function CourseDetailPage({ courseId }: { courseId: string }) {
  const { t, pick, num, can, language } = useAdmin();
  const { data, error, loading, reload, setData } = useResource(() => adminApi.course(courseId), [courseId]);
  const [tab, setTab] = useState("overview");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<"student" | "instructor" | null>(null);
  const [removing, setRemoving] = useState<RosterEntry | null>(null);
  const errorText = useErrorText();
  const manageEnrollment = can("admin.enrollments.manage");
  const refresh = () => { invalidateLookups(); reload(); };

  async function remove() {
    if (!removing || !data) return;
    try {
      if (removing.role === "student") await adminApi.unenroll([removing.id], [data.id]);
      else await adminApi.removeTeaching([removing.id], [data.id]);
      toast.success(t("Removed."));
      refresh();
    } catch (e) { toast.error(errorText(e).message); throw e; }
  }

  async function setFlags(entry: RosterEntry, canReview: boolean, canPublish: boolean) {
    if (!data) return;
    try { await adminApi.updateTeaching(entry.id, data.id, canReview, canPublish); toast.success(t("Changes saved.")); refresh(); }
    catch (e) { toast.error(errorText(e).message); }
  }

  const students = data?.roster.filter(r => r.role === "student" && r.active) ?? [];
  const instructors = data?.roster.filter(r => r.role === "instructor" && r.active) ?? [];
  const personColumns = (role: "student" | "instructor"): Column<RosterEntry>[] => [
    { key: "name", header: t("Name"), primary: true, cell: r => <Link className="font-medium hover:text-primary" href={`/admin/${role}s/${encodeURIComponent(r.id)}`}>{pick(r.name)}</Link> },
    { key: "email", header: t("Email"), cell: r => r.email ? <span dir="ltr">{r.email}</span> : <Muted>—</Muted> },
    { key: "institution", header: t("Institution ID"), hideOnMobile: true, cell: r => r.institution_id ? <span dir="ltr">{r.institution_id}</span> : <Muted>—</Muted> },
    { key: "status", header: t("Account status"), cell: r => <StatusBadge status={r.status} /> },
    ...(role === "instructor" ? [
      { key: "review", header: t("Can review"), cell: (r: RosterEntry) => <input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={r.can_review} disabled={!manageEnrollment}
        aria-label={`${t("Can review")} — ${pick(r.name)}`} onChange={e => setFlags(r, e.target.checked, r.can_publish)} /> },
      { key: "publish", header: t("Can publish"), cell: (r: RosterEntry) => <input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={r.can_publish} disabled={!manageEnrollment}
        aria-label={`${t("Can publish")} — ${pick(r.name)}`} onChange={e => setFlags(r, r.can_review, e.target.checked)} /> },
    ] : []),
    ...(manageEnrollment ? [{ key: "actions", header: t("Actions"), cell: (r: RosterEntry) =>
      <Button size="sm" variant="ghost" onClick={() => setRemoving(r)} aria-label={`${t("Remove")} ${pick(r.name)}`}><Trash2 aria-hidden="true" /></Button> }] : []),
  ];

  return <>
    <Link href="/admin/courses" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />{t("Courses")}
    </Link>
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && <>
        <PageHeader eyebrow={<span dir="ltr" className="font-mono">{data.code}</span>} title={pick(data.title)}
          description={data.description ? pick(data.description) : undefined}
          actions={<>
            <StatusBadge status={data.status} />
            {can("admin.courses.manage") && <Button variant="outline" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />{t("Edit")}</Button>}
          </>} />
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: "overview", label: t("Overview") },
          { value: "students", label: t("Enrolled students"), count: students.length },
          { value: "instructors", label: t("Assigned instructors"), count: instructors.length },
          { value: "activity", label: t("Activity") },
        ]}>
          <TabPanel value="overview" className="grid gap-6 lg:grid-cols-2">
            <Panel title={t("Course information")}>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Definition label={t("Faculty")}>{data.faculty ? pick(data.faculty.name) : <Muted>—</Muted>}</Definition>
                <Definition label={t("Department / Major")}>{data.major ? pick(data.major.name) : <Muted>—</Muted>}</Definition>
                <Definition label={t("Credit hours")}>{data.credit_hours != null ? num(data.credit_hours) : <Muted>—</Muted>}</Definition>
                <Definition label={t("Academic level")}>{data.level != null ? t("Level {n}", { n: num(data.level) }) : <Muted>—</Muted>}</Definition>
                <Definition label={t("Academic term")}>{data.term ? <>{termLabel(data.term, language)}{data.term.is_current && <Badge tone="brand" className="ms-2">{t("Current term")}</Badge>}</> : <Muted>—</Muted>}</Definition>
                <Definition label={t("Open enrollment")}>{data.open_enrollment ? t("Yes") : t("No")}</Definition>
              </dl>
            </Panel>
            <Panel title={t("Prerequisites")}>
              {data.prerequisites.length ? <ul className="flex flex-wrap gap-2">
                {data.prerequisites.map(p => <li key={p.id}><Link href={`/admin/courses/${encodeURIComponent(p.id)}`}><Badge tone="brand"><span dir="ltr">{p.code}</span> · {pick(p.title)}</Badge></Link></li>)}
              </ul> : <Muted>{t("No prerequisites.")}</Muted>}
            </Panel>
          </TabPanel>
          {(["student", "instructor"] as const).map(role => <TabPanel key={role} value={role === "student" ? "students" : "instructors"}>
            <section className="rounded-xl border border-border bg-card shadow-card">
              {manageEnrollment && <div className="flex justify-end border-b border-border p-4">
                <Button size="sm" onClick={() => setAdding(role)} disabled={data.status === "archived"}><Plus aria-hidden="true" />{role === "student" ? t("Enroll students") : t("Assign instructor")}</Button>
              </div>}
              <DataTable caption={role === "student" ? t("Enrolled students") : t("Assigned instructors")} columns={personColumns(role)}
                rows={role === "student" ? students : instructors} rowKey={r => r.id}
                empty={role === "student" ? t("No students are enrolled in this course.") : t("No instructor is assigned to this course.")} />
            </section>
          </TabPanel>)}
          <TabPanel value="activity"><Panel title={t("Activity")}><ActivityList entries={data.activity} empty={t("No administrative activity yet.")} /></Panel></TabPanel>
        </Tabs>
        {editing && <CourseForm open={editing} onOpenChange={setEditing} course={data} onSaved={(saved: CourseDetail) => { invalidateLookups(); setData(saved); }} />}
        {adding && <AddToCourse course={data} role={adding} onClose={() => setAdding(null)} onSaved={refresh} />}
        {removing && <Confirm open onOpenChange={open => !open && setRemoving(null)} onConfirm={remove} destructive confirmLabel={t("Remove")}
          title={t("Remove {name} from {course}?", { name: pick(removing.name), course: data.code })}
          description={t("The access is deactivated, not deleted. History and learning records are kept.")} />}
      </>}
    </LoadState>
  </>;
}

function AddToCourse({ course, role, onClose, onSaved }: { course: CourseDetail; role: "student" | "instructor"; onClose: () => void; onSaved: () => void }) {
  const { t, pick, num } = useAdmin();
  const people = usePeopleOptions(role);
  const errorText = useErrorText();
  const [ids, setIds] = useState<string[]>([]);
  const [canReview, setCanReview] = useState(true);
  const [canPublish, setCanPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const present = new Set(course.roster.filter(r => r.role === role && r.active).map(r => r.id));

  async function submit() {
    if (!ids.length || busy) return;
    setBusy(true); setSummary(null);
    try {
      const result = role === "student" ? await adminApi.enroll(ids, [course.id]) : await adminApi.assignTeaching(ids, [course.id], canReview, canPublish);
      const added = result.created + result.reactivated;
      if (result.conflicts.length) toast.error(t("{n} could not be added because they already hold another role in this course.", { n: num(result.conflicts.length) }));
      toast.success(t("{n} added.", { n: num(added) }));
      onSaved(); onClose();
    } catch (e) { setSummary(errorText(e).message); } finally { setBusy(false); }
  }

  return <Modal open onOpenChange={open => !open && !busy && onClose()} title={role === "student" ? t("Enroll students") : t("Assign instructor")} description={`${course.code} · ${pick(course.title)}`}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button onClick={submit} disabled={busy || !ids.length} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <div className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <MultiPicker label={role === "student" ? t("Students") : t("Instructors")} value={ids} onChange={setIds} loading={!people}
        options={(people ?? []).filter(p => p.status === "active" && !present.has(p.id)).map(p => ({ value: p.id, label: pick(p.name), detail: p.email ?? p.institution_id ?? undefined }))} />
      {role === "instructor" && <>
        <Toggle checked={canReview} onChange={setCanReview} label={t("Can review")} description={t("May review generated course material")} />
        <Toggle checked={canPublish} onChange={setCanPublish} label={t("Can publish")} description={t("May publish course material to students")} />
      </>}
    </div>
  </Modal>;
}
