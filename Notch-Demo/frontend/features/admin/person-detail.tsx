"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, KeyRound, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { termLabel } from "@/lib/academic-term";
import { adminApi, PEOPLE_PATH, type PersonDetail, type PersonRole } from "./api";
import { BarList } from "./charts";
import { ActivityList } from "./dashboard";
import { invalidateLookups, useCourseOptions, useCurricula, usePeopleOptions } from "./lookups";
import { PersonForm } from "./people";
import { useAdmin } from "./session";
import { Confirm, Definition, Field, LoadState, Modal, MultiPicker, Muted, Panel, SecretReveal, SelectInput, StatusBadge, TabPanel, Tabs, TextInput, Toggle, toast, useErrorText, useResource } from "./ui";

const BACK: Record<PersonRole, string> = { student: "Students", instructor: "Instructors", advisor: "Advisors" };

export function PersonDetailPage({ role, personId }: { role: PersonRole; personId: string }) {
  const { t, pick, date, can } = useAdmin();
  const { data, error, loading, reload, setData } = useResource(() => adminApi.person(role, personId), [role, personId]);
  const [tab, setTab] = useState("overview");
  const [editing, setEditing] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const refresh = (detail?: PersonDetail) => { invalidateLookups(); if (detail) setData(detail); else reload(); };

  const tabs = [
    { value: "overview", label: t("Overview") },
    ...(role !== "advisor" ? [{ value: "courses", label: role === "student" ? t("Courses") : t("Teaching"), count: data?.enrollments.filter(e => e.active).length }] : []),
    ...(role === "student" ? [{ value: "advisor", label: t("Academic Advisor") }, { value: "record", label: t("Academic Record") }] : []),
    ...(role === "advisor" ? [{ value: "students", label: t("Assigned students"), count: data?.students?.length }] : []),
    { value: "activity", label: t("Activity") },
  ];
  return <>
    <Link href={`/admin/${PEOPLE_PATH[role]}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />{t(BACK[role])}
    </Link>
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && <>
        <PageHeader eyebrow={<StatusBadge status={data.status} />} title={pick(data.name)}
          description={<span dir="ltr">{data.email ?? t("No login")}{data.institution_id ? ` · ${data.institution_id}` : ""}</span>}
          actions={<>
            {can("admin.users.update") && data.account_id && <Button variant="outline" onClick={() => setEditing(true)}><Pencil aria-hidden="true" />{t("Edit profile")}</Button>}
            {can("admin.users.update") && data.account_id && <Button variant="outline" onClick={() => setResetOpen(true)}><KeyRound aria-hidden="true" />{t("Reset password")}</Button>}
            {can("admin.users.deactivate") && data.account_id && <Button variant={data.status === "active" ? "destructive" : "default"} onClick={() => setStatusOpen(true)}>
              <Power aria-hidden="true" />{data.status === "active" ? t("Deactivate") : t("Activate")}</Button>}
          </>} />
        <Tabs value={tab} onChange={setTab} tabs={tabs}>
          <TabPanel value="overview" className="grid gap-6 lg:grid-cols-3">
            <Panel title={t("Personal information")}>
              <dl className="grid gap-4">
                <Definition label={t("Name (English)")}>{data.name.en}</Definition>
                <Definition label={t("Name (Arabic)")}><span dir="rtl" lang="ar">{data.name.ar}</span></Definition>
                <Definition label={t("University email")}><span dir="ltr">{data.email ?? "—"}</span></Definition>
              </dl>
            </Panel>
            <Panel title={t("Academic information")}>
              <dl className="grid gap-4">
                <Definition label={t("Institutional ID")}><span dir="ltr">{data.institution_id ?? "—"}</span></Definition>
                <Definition label={t("Faculty")}>{data.faculty ? pick(data.faculty.name) : <Muted>{t("Not set")}</Muted>}</Definition>
                <Definition label={t("Department / Major")}>{data.major ? pick(data.major.name) : <Muted>{t("Not set")}</Muted>}</Definition>
                {role === "student" && <Definition label={t("Academic year")}>{data.academic_year ? t("Year {n}", { n: data.academic_year }) : <Muted>{t("Not set")}</Muted>}</Definition>}
              </dl>
            </Panel>
            <Panel title={t("Account information")}>
              <dl className="grid gap-4">
                <Definition label={t("Account status")}><StatusBadge status={data.status} /></Definition>
                <Definition label={t("Last sign-in")}>{data.last_login ? date(data.last_login, true) : <Muted>{t("Never")}</Muted>}</Definition>
                <Definition label={t("Reference ID")}><code dir="ltr" className="text-xs">{data.id}</code></Definition>
                {role === "advisor" && <Definition label={t("Caseload")}>{data.students?.length ?? 0}</Definition>}
              </dl>
            </Panel>
          </TabPanel>
          {role !== "advisor" && <TabPanel value="courses"><CoursesTab role={role} person={data} onChange={refresh} /></TabPanel>}
          {role === "student" && <TabPanel value="advisor"><AdvisorTab person={data} onChange={refresh} /></TabPanel>}
          {role === "student" && <TabPanel value="record"><RecordTab person={data} onChange={refresh} /></TabPanel>}
          {role === "advisor" && <TabPanel value="students"><CaseloadTab person={data} onChange={refresh} /></TabPanel>}
          <TabPanel value="activity"><Panel title={t("Activity")}><ActivityList entries={data.activity} empty={t("No activity recorded for this account.")} /></Panel></TabPanel>
        </Tabs>
        {editing && <PersonForm role={role} person={data} open={editing} onOpenChange={setEditing} onSaved={refresh} />}
        <Confirm open={statusOpen} onOpenChange={setStatusOpen} destructive={data.status === "active"}
          title={data.status === "active" ? t("Deactivate this account?") : t("Activate this account?")}
          description={data.status === "active" ? t("{name} will no longer be able to sign in, and any open session stops working. Learning history, enrollments and academic records are kept.", { name: pick(data.name) })
            : t("{name} will be able to sign in again with their existing memberships.", { name: pick(data.name) })}
          confirmLabel={data.status === "active" ? t("Deactivate") : t("Activate")}
          onConfirm={async () => { const next = await adminApi.setPersonActive(role, data.id, data.status !== "active"); refresh(next); toast.success(next.status === "active" ? t("Account activated.") : t("Account deactivated.")); }} />
        {resetOpen && <ResetPassword role={role} person={data} onClose={() => setResetOpen(false)} />}
      </>}
    </LoadState>
  </>;
}

function ResetPassword({ role, person, onClose }: { role: PersonRole; person: PersonDetail; onClose: () => void }) {
  const { t } = useAdmin();
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorText = useErrorText();
  return <Modal open onOpenChange={next => !next && !busy && onClose()} title={t("Reset this password?")} description={secret ? undefined : t("Leave the field empty to generate a strong temporary password. It is shown once; share it securely.")}
    footer={secret ? <Button onClick={onClose}>{t("Close")}</Button> : <><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button disabled={busy} aria-busy={busy} onClick={async () => {
        setBusy(true); setError(null);
        try {
          const result = await adminApi.resetPassword(role, person.id, password || undefined);
          toast.success(t("Password reset."));
          if (result.temporary_password) setSecret(result.temporary_password); else onClose();
        } catch (e) { setError(errorText(e).message); } finally { setBusy(false); }
      }}>{t("Reset password")}</Button></>}>
    {secret ? <SecretReveal secret={secret} /> : <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
      <Field label={t("New password")}>{p => <TextInput {...p} type="password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" />}</Field>
    </div>}
  </Modal>;
}

function CoursesTab({ role, person, onChange }: { role: PersonRole; person: PersonDetail; onChange: () => void }) {
  const { t, pick, num, can, language } = useAdmin();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const manage = can("admin.enrollments.manage");
  const active = person.enrollments.filter(e => e.active);
  const past = person.enrollments.filter(e => !e.active);
  return <div className="space-y-6">
    <Panel title={role === "student" ? t("Enrolled courses") : t("Assigned courses")} bodyClassName="p-0"
      actions={manage && person.status === "active" && <Button size="sm" onClick={() => setAdding(true)}><Plus aria-hidden="true" />{t("Add to course")}</Button>}>
      {!active.length ? <div className="p-5"><EmptyState title={role === "student" ? t("Not enrolled in any course.") : t("Not assigned to any course.")} /></div> :
        <ul className="divide-y divide-border">
          {active.map(e => <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <Link href={`/admin/courses/${encodeURIComponent(e.id)}`} className="font-medium hover:text-primary">{e.code} · {pick(e.title)}</Link>
              <p className="text-xs text-muted-foreground">{[e.term ? termLabel(e.term, language) : null, e.credit_hours != null ? `${num(e.credit_hours)} ${t("Credit hours")}` : null, role === "instructor" ? `${num(e.student_count)} ${t("Students")}` : null].filter(Boolean).join(" · ")}</p>
            </div>
            {role === "student" && <Badge tone={e.consent === "active" ? "success" : e.consent === "withdrawn" ? "danger" : "neutral"}>{e.consent === "active" ? t("Consent given") : e.consent === "withdrawn" ? t("Consent withdrawn") : t("No consent yet")}</Badge>}
            {role === "instructor" && <TeachingFlags personId={person.id} courseId={e.id} review={e.can_review} publish={e.can_publish} editable={manage} onChange={onChange} />}
            {manage && <Button size="sm" variant="ghost" onClick={() => setRemoving(e.id)} aria-label={`${t("Remove")} ${e.code}`}><Trash2 aria-hidden="true" /></Button>}
          </li>)}
        </ul>}
    </Panel>
    {past.length > 0 && <Panel title={t("Removed")} bodyClassName="p-0"><ul className="divide-y divide-border">
      {past.map(e => <li key={e.id} className="flex items-center gap-3 px-5 py-3 text-sm text-muted-foreground"><span className="flex-1">{e.code} · {pick(e.title)}</span><Badge tone="neutral">{t("Removed")}</Badge></li>)}
    </ul></Panel>}
    {adding && <AddCourses role={role} person={person} onClose={() => setAdding(false)} onDone={onChange} />}
    <Confirm open={!!removing} onOpenChange={open => !open && setRemoving(null)} destructive
      title={role === "student" ? t("Remove this enrollment?") : t("Remove teaching assignment?")}
      description={role === "student" ? t("The course disappears from the student's portal and the instructor's roster. Learning history is kept and the student can be enrolled again.") : t("The instructor loses access to this course in the Instructor Portal. Course content and history are kept.")}
      confirmLabel={t("Remove")}
      onConfirm={async () => {
        const result = role === "student" ? await adminApi.unenroll([person.id], [removing!]) : await adminApi.removeTeaching([person.id], [removing!]);
        toast.success(t("Removed {n}.", { n: result.removed })); onChange();
      }} />
  </div>;
}

function TeachingFlags({ personId, courseId, review, publish, editable, onChange }: { personId: string; courseId: string; review: boolean; publish: boolean; editable: boolean; onChange: () => void }) {
  const { t } = useAdmin();
  const errorText = useErrorText();
  const save = async (nextReview: boolean, nextPublish: boolean) => {
    try { await adminApi.updateTeaching(personId, courseId, nextReview, nextPublish); toast.success(t("Permissions updated.")); onChange(); }
    catch (e) { toast.error(errorText(e).message); }
  };
  if (!editable) return <div className="flex gap-1">{review && <Badge tone="brand">{t("Can review")}</Badge>}{publish && <Badge tone="brand">{t("Can publish")}</Badge>}</div>;
  return <div className="flex flex-wrap gap-4">
    <Toggle checked={review} onChange={v => save(v, publish)} label={t("Can review")} />
    <Toggle checked={publish} onChange={v => save(review, v)} label={t("Can publish")} />
  </div>;
}

function AddCourses({ role, person, onClose, onDone }: { role: PersonRole; person: PersonDetail; onClose: () => void; onDone: () => void }) {
  const { t, pick } = useAdmin();
  const courses = useCourseOptions();
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState(true);
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorText = useErrorText();
  const taken = new Set(person.enrollments.filter(e => e.active).map(e => e.id));
  return <Modal open onOpenChange={next => !next && !busy && onClose()} title={t("Add to course")} footer={<>
    <Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
    <Button disabled={busy || !selected.length} aria-busy={busy} onClick={async () => {
      setBusy(true); setError(null);
      try {
        const result = role === "student" ? await adminApi.enroll([person.id], selected) : await adminApi.assignTeaching([person.id], selected, review, publish);
        toast.success(t(role === "student" ? "Enrolled {created} new, restored {reactivated}, {unchanged} already enrolled." : "Assigned {created} new, restored {reactivated}, {unchanged} already assigned.", { created: result.created, reactivated: result.reactivated, unchanged: result.unchanged }));
        if (result.conflicts.length) toast.error(t("{n} pairs were skipped: the person already holds that course in another role.", { n: result.conflicts.length }));
        onDone(); onClose();
      } catch (e) { setError(errorText(e).message); } finally { setBusy(false); }
    }}>{role === "student" ? t("Enroll") : t("Assign")}</Button></>}>
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
      <MultiPicker label={t("Choose courses")} value={selected} onChange={setSelected} loading={!courses}
        options={(courses ?? []).filter(c => c.status === "active" && !taken.has(c.id)).map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}`, detail: c.major ? pick(c.major.name) : undefined }))} />
      {role === "instructor" && <div className="grid gap-3 sm:grid-cols-2"><Toggle checked={review} onChange={setReview} label={t("Can review")} /><Toggle checked={publish} onChange={setPublish} label={t("Can publish")} /></div>}
    </div>
  </Modal>;
}

function AdvisorTab({ person, onChange }: { person: PersonDetail; onChange: () => void }) {
  const { t, pick, can } = useAdmin();
  const advisors = usePeopleOptions("advisor");
  const [choice, setChoice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const current = person.advisors ?? [];
  return <div className="grid gap-6 lg:grid-cols-2">
    <Panel title={t("Current advisor")}>
      {current.length ? <ul className="space-y-2">{current.map(a => <li key={a.id}><Link href={`/admin/advisors/${encodeURIComponent(a.id)}`} className="font-medium hover:text-primary">{pick(a.name)}</Link></li>)}</ul>
        : <p className="text-sm text-muted-foreground">{t("This student has no advisor.")}</p>}
      {can("admin.advisors.assign") && <div className="mt-5 space-y-3 border-t border-border pt-5">
        <Field label={current.length ? t("Reassign advisor") : t("Assign advisor")}>{p => <SelectInput {...p} value={choice} onChange={e => setChoice(e.target.value)} placeholder={t("Choose an advisor")}
          options={(advisors ?? []).filter(a => a.status === "active" && !current.some(c => c.id === a.id)).map(a => ({ value: a.id, label: `${pick(a.name)} (${a.student_count ?? 0})` }))} />}</Field>
        <Button disabled={!choice} onClick={() => setConfirm(true)}>{current.length ? t("Reassign advisor") : t("Assign advisor")}</Button>
      </div>}
    </Panel>
    <Panel title={t("Advisor history")}>
      {person.advisor_history?.length ? <ul className="space-y-2 text-sm">{person.advisor_history.map(h => <li key={h.id} className="flex items-center justify-between gap-2">
        <span>{h.name ? pick(h.name) : h.id}</span><Badge tone={h.active ? "success" : "neutral"}>{h.active ? t("Active") : t("Removed")}</Badge></li>)}</ul>
        : <p className="text-sm text-muted-foreground">{t("No data yet.")}</p>}
    </Panel>
    <Confirm open={confirm} onOpenChange={setConfirm} title={current.length ? t("Reassign advisor") : t("Assign advisor")}
      description={t("The advisor immediately loses access to these students. Their records are unchanged.")} confirmLabel={t("Confirm")}
      onConfirm={async () => { const r = await adminApi.assignAdvisor(choice, [person.id], true); toast.success(t("Assigned {assigned}, replaced {replaced} previous assignments.", r)); setChoice(""); onChange(); }} />
  </div>;
}

function RecordTab({ person, onChange }: { person: PersonDetail; onChange: () => void }) {
  const { t, num, date, can } = useAdmin();
  const curricula = useCurricula();
  const [version, setVersion] = useState("");
  const [record, setRecord] = useState({ course_code: "", term: "", status: "completed" });
  const [busy, setBusy] = useState(false);
  const errorText = useErrorText();
  const academic = person.academic;
  if (!academic?.available) return <EmptyState title={t("Academic records are unavailable while the account is inactive.")} />;
  const manage = can("admin.curriculum.manage");
  const statusLabel = { completed: t("Completed"), failed: t("Failed"), withdrawn: t("Withdrawn") };
  return <div className="grid gap-6 lg:grid-cols-2">
    <Panel title={t("Current curriculum")}>
      {academic.current ? <p className="text-sm"><span className="font-medium">{academic.current.major_id}</span> · {t("Version {n}", { n: num(academic.current.version) })} <Muted>· {date(academic.current.assigned_at)}</Muted></p>
        : <p className="text-sm text-muted-foreground">{t("No curriculum assigned.")}</p>}
      {manage && <div className="mt-5 flex flex-wrap items-end gap-2 border-t border-border pt-5">
        <Field label={t("Assign curriculum")} className="min-w-56 flex-1">{p => <SelectInput {...p} value={version} onChange={e => setVersion(e.target.value)} placeholder={t("Choose a curriculum version")}
          options={(curricula?.releases ?? []).map(r => ({ value: `${r.major_id}@${r.version}`, label: `${r.label} · ${t("Version {n}", { n: num(r.version) })}` }))} />}</Field>
        <Button disabled={!version || busy} onClick={async () => {
          setBusy(true);
          try { const [major, v] = version.split("@"); await adminApi.assignCurriculum(person.id, major, Number(v)); toast.success(t("Curriculum assigned.")); setVersion(""); onChange(); }
          catch (e) { toast.error(errorText(e).message); } finally { setBusy(false); }
        }}>{t("Assign")}</Button>
      </div>}
      {academic.assignments.length > 1 && <div className="mt-5 border-t border-border pt-4"><p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t("Assignment history")}</p>
        <ul className="space-y-1 text-sm">{academic.assignments.map(a => <li key={a.assigned_at}>{a.major_id} · {t("Version {n}", { n: num(a.version) })} <Muted>· {date(a.assigned_at)}</Muted></li>)}</ul></div>}
    </Panel>
    <Panel title={t("Academic records")} description={t("Academic records are append-only: a new entry supersedes the previous one for that course.")}>
      {academic.academic_records.length ? <ul className="divide-y divide-border text-sm">{academic.academic_records.map(r => <li key={r.recorded_at + r.course_code} className="flex items-center gap-3 py-2">
        <span className="font-mono text-xs" dir="ltr">{r.course_code}</span><span className="flex-1 text-muted-foreground">{r.term}</span>
        <Badge tone={r.status === "completed" ? "success" : r.status === "failed" ? "danger" : "warning"}>{statusLabel[r.status]}</Badge></li>)}</ul>
        : <p className="text-sm text-muted-foreground">{t("No academic records yet.")}</p>}
      {manage && <form className="mt-5 grid gap-3 border-t border-border pt-5 sm:grid-cols-3" onSubmit={async e => {
        e.preventDefault();
        if (!record.course_code || !record.term) return;
        setBusy(true);
        try { await adminApi.recordAcademicStatus(person.id, record); toast.success(t("Changes saved.")); setRecord({ course_code: "", term: "", status: "completed" }); onChange(); }
        catch (error) { toast.error(errorText(error).message); } finally { setBusy(false); }
      }}>
        <Field label={t("Course code")} required>{p => <TextInput {...p} dir="ltr" value={record.course_code} onChange={e => setRecord(r => ({ ...r, course_code: e.target.value.toUpperCase() }))} placeholder="CET111" />}</Field>
        <Field label={t("Term")} required>{p => <TextInput {...p} value={record.term} onChange={e => setRecord(r => ({ ...r, term: e.target.value }))} placeholder="Fall 2026" />}</Field>
        <Field label={t("Status")} required>{p => <SelectInput {...p} value={record.status} onChange={e => setRecord(r => ({ ...r, status: e.target.value }))} options={Object.entries(statusLabel).map(([value, label]) => ({ value, label }))} />}</Field>
        <Button type="submit" disabled={busy} className="sm:col-span-3 sm:justify-self-end">{t("Record an academic status")}</Button>
      </form>}
    </Panel>
  </div>;
}

function CaseloadTab({ person, onChange }: { person: PersonDetail; onChange: () => void }) {
  const { t, pick, num, can } = useAdmin();
  const students = usePeopleOptions("student");
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorText = useErrorText();
  const assigned = person.students ?? [];
  const years = Object.entries(person.year_distribution ?? {}).map(([year, value]) => ({ label: year === "unknown" ? t("Unknown") : t("Year {n}", { n: year }), value }));
  return <div className="grid gap-6 lg:grid-cols-3">
    <Panel title={t("Assigned students")} className="lg:col-span-2" bodyClassName="p-0"
      actions={can("admin.advisors.assign") && <Button size="sm" onClick={() => setAdding(true)}><Plus aria-hidden="true" />{t("Assign students")}</Button>}>
      {!assigned.length ? <div className="p-5"><EmptyState title={t("No students assigned.")} /></div> : <ul className="divide-y divide-border">
        {assigned.map(s => <li key={s.id} className="flex items-center gap-3 px-5 py-3">
          <div className="min-w-0 flex-1"><Link href={`/admin/students/${encodeURIComponent(s.id)}`} className="font-medium hover:text-primary">{pick(s.name)}</Link>
            <p className="text-xs text-muted-foreground" dir="ltr">{[s.institution_id, s.email].filter(Boolean).join(" · ")}</p></div>
          {s.academic_year && <Badge tone="neutral">{t("Year {n}", { n: num(s.academic_year) })}</Badge>}
          <StatusBadge status={s.status} />
          {can("admin.advisors.assign") && <Button size="sm" variant="ghost" onClick={() => setRemoving(s.id)} aria-label={`${t("Remove from caseload")}: ${pick(s.name)}`}><Trash2 aria-hidden="true" /></Button>}
        </li>)}
      </ul>}
    </Panel>
    <Panel title={t("Students by academic year")}><BarList caption={t("Students by academic year")} data={years} /></Panel>
    {adding && <Modal open onOpenChange={next => !next && !busy && setAdding(false)} title={t("Assign students")} footer={<>
      <Button variant="outline" onClick={() => setAdding(false)} disabled={busy}>{t("Cancel")}</Button>
      <Button disabled={!selected.length || busy} aria-busy={busy} onClick={async () => {
        setBusy(true);
        try { const r = await adminApi.assignAdvisor(person.id, selected, false); toast.success(t("Assigned {assigned}, replaced {replaced} previous assignments.", r)); setSelected([]); setAdding(false); onChange(); }
        catch (e) { toast.error(errorText(e).message); } finally { setBusy(false); }
      }}>{t("Assign")}</Button></>}>
      <MultiPicker label={t("Choose students")} value={selected} onChange={setSelected} loading={!students}
        options={(students ?? []).filter(s => !assigned.some(a => a.id === s.id)).map(s => ({ value: s.id, label: pick(s.name), detail: [s.institution_id, s.advisors?.length ? `${t("Advisor")}: ${s.advisors.map(a => pick(a.name)).join(", ")}` : t("No advisor")].filter(Boolean).join(" · ") }))} />
    </Modal>}
    <Confirm open={!!removing} onOpenChange={open => !open && setRemoving(null)} destructive title={t("Remove these students from this advisor?")}
      description={t("The advisor immediately loses access to these students. Their records are unchanged.")} confirmLabel={t("Remove")}
      onConfirm={async () => { const r = await adminApi.removeAdvisor(person.id, [removing!]); toast.success(t("Removed {n}.", { n: r.removed })); onChange(); }} />
  </div>;
}
