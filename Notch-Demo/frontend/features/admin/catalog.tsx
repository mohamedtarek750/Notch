"use client";
import Link from "next/link";
import { useState } from "react";
import { Archive, ArchiveRestore, Building2, Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Bilingual } from "@/services/api-types";
import { adminApi, type FacultyNode, type MajorNode } from "./api";
import { invalidateLookups } from "./lookups";
import { useAdmin } from "./session";
import { Confirm, Field, LoadState, Modal, Muted, Panel, SelectInput, StatusBadge, TextInput, toast, useErrorText, useResource } from "./ui";

type Editing =
  | { kind: "faculty"; faculty?: FacultyNode }
  | { kind: "major"; facultyId: string; major?: MajorNode };
type Archiving = { kind: "faculty" | "major"; id: string; name: Bilingual; archive: boolean };

/** Faculties and their majors (departments): the catalog records every portal reads. */
export function CatalogPage() {
  const { t, pick, num, can } = useAdmin();
  const { data, error, loading, reload } = useResource(() => adminApi.catalog(), []);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [archiving, setArchiving] = useState<Archiving | null>(null);
  const errorText = useErrorText();
  const manage = can("admin.courses.manage");
  const saved = () => { invalidateLookups(); reload(); };

  async function toggleArchive() {
    if (!archiving) return;
    const body = { status: archiving.archive ? "archived" : "active" };
    try {
      if (archiving.kind === "faculty") await adminApi.updateFaculty(archiving.id, body);
      else await adminApi.updateMajor(archiving.id, body);
      toast.success(archiving.archive ? t("Archived.") : t("Restored."));
      saved();
    } catch (e) { toast.error(errorText(e).message); throw e; }
  }

  return <>
    <PageHeader eyebrow={<><Building2 className="size-3.5" aria-hidden="true" />{t("Academic Management")}</>} title={t("Faculties & Departments")}
      description={t("Faculties and their majors. Courses, students and instructors are placed in these.")}
      actions={manage && <Button onClick={() => setEditing({ kind: "faculty" })}><Plus aria-hidden="true" />{t("Add faculty")}</Button>} />
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && (data.faculties.length ? <div className="space-y-6">
        {data.faculties.map(faculty => <Panel key={faculty.id}
          title={<span className="flex flex-wrap items-center gap-2">{pick(faculty.name)}<StatusBadge status={faculty.status} /></span>}
          description={t("{students} students · {instructors} instructors · {advisors} advisors · {courses} courses", {
            students: num(faculty.students), instructors: num(faculty.instructors), advisors: num(faculty.advisors), courses: num(faculty.courses),
          })}
          actions={manage && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing({ kind: "major", facultyId: faculty.id })} disabled={faculty.status === "archived"}><Plus aria-hidden="true" />{t("Add major")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "faculty", faculty })}><Pencil aria-hidden="true" />{t("Edit")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setArchiving({ kind: "faculty", id: faculty.id, name: faculty.name, archive: faculty.status === "active" })}>
              {faculty.status === "active" ? <><Archive aria-hidden="true" />{t("Archive")}</> : <><ArchiveRestore aria-hidden="true" />{t("Restore")}</>}
            </Button>
          </div>}>
          {faculty.majors.length ? <ul className="divide-y divide-border">
            {faculty.majors.map(major => <li key={major.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">{pick(major.name)} <StatusBadge status={major.status} /></p>
                <p className="text-xs text-muted-foreground">
                  <Link className="hover:text-primary" href={`/admin/students?faculty_id=${encodeURIComponent(faculty.id)}&major_id=${encodeURIComponent(major.id)}`}>{t("{n} students", { n: num(major.students) })}</Link>
                  {" · "}{t("{n} instructors", { n: num(major.instructors) })}{" · "}
                  <Link className="hover:text-primary" href={`/admin/courses?major_id=${encodeURIComponent(major.id)}`}>{t("{n} courses", { n: num(major.courses) })}</Link>
                </p>
              </div>
              {manage && <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "major", facultyId: faculty.id, major })} aria-label={`${t("Edit")} ${pick(major.name)}`}><Pencil aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" onClick={() => setArchiving({ kind: "major", id: major.id, name: major.name, archive: major.status === "active" })}
                  aria-label={`${major.status === "active" ? t("Archive") : t("Restore")} ${pick(major.name)}`}>
                  {major.status === "active" ? <Archive aria-hidden="true" /> : <ArchiveRestore aria-hidden="true" />}
                </Button>
              </div>}
            </li>)}
          </ul> : <Muted>{t("No majors in this faculty yet.")}</Muted>}
        </Panel>)}
        {(data.unplaced_courses.length > 0 || data.orphan_majors.length > 0) && <Panel title={t("Needs placement")}>
          {data.orphan_majors.length > 0 && <p className="mb-2 text-sm">{t("Majors whose faculty is missing")}: {data.orphan_majors.map(m => pick(m.name)).join("، ")}</p>}
          {data.unplaced_courses.length > 0 && <div className="flex flex-wrap gap-2">
            <span className="text-sm">{t("Courses without a major")}:</span>
            {data.unplaced_courses.map(c => <Link key={c.id} href={`/admin/courses/${encodeURIComponent(c.id)}`}><Badge tone="warning"><span dir="ltr">{c.code}</span></Badge></Link>)}
          </div>}
        </Panel>}
      </div> : <EmptyState title={t("No faculties yet.")} description={manage ? t("Add the first faculty to start building the catalog.") : undefined} />)}
    </LoadState>
    {editing && <CatalogForm editing={editing} faculties={data?.faculties ?? []} onClose={() => setEditing(null)} onSaved={saved} />}
    {archiving && <Confirm open onOpenChange={open => !open && setArchiving(null)} onConfirm={toggleArchive}
      title={archiving.archive ? t("Archive {name}?", { name: pick(archiving.name) }) : t("Restore {name}?", { name: pick(archiving.name) })}
      description={archiving.archive ? t("Archived entries stay in the database and in history, but cannot receive new courses or people.") : t("The entry becomes available again.")}
      confirmLabel={archiving.archive ? t("Archive") : t("Restore")} destructive={archiving.archive} />}
  </>;
}

function CatalogForm({ editing, faculties, onClose, onSaved }: { editing: Editing; faculties: FacultyNode[]; onClose: () => void; onSaved: () => void }) {
  const { t, pick } = useAdmin();
  const errorText = useErrorText();
  const current = editing.kind === "faculty" ? editing.faculty : editing.major;
  const [en, setEn] = useState(current?.name.en ?? "");
  const [ar, setAr] = useState(current?.name.ar ?? "");
  const [facultyId, setFacultyId] = useState(editing.kind === "major" ? editing.facultyId : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = editing.kind === "faculty" ? (current ? t("Edit faculty") : t("Add faculty")) : (current ? t("Edit major") : t("Add major"));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!en.trim()) { setErrors({ name: t("This field is required.") }); return; }
    if (busy) return;
    setBusy(true); setSummary(null); setErrors({});
    const name = { en: en.trim(), ar: ar.trim() || en.trim() };
    try {
      if (editing.kind === "faculty") {
        if (editing.faculty) await adminApi.updateFaculty(editing.faculty.id, { name });
        else await adminApi.createFaculty(name);
      } else if (editing.major) {
        await adminApi.updateMajor(editing.major.id, { name, ...(facultyId !== editing.major.faculty_id ? { faculty_id: facultyId } : {}) });
      } else {
        await adminApi.createMajor(facultyId, name);
      }
      toast.success(current ? t("Changes saved.") : t("Created."));
      onSaved(); onClose();
    } catch (e) { const text = errorText(e); setErrors(text.fields); setSummary(text.message); } finally { setBusy(false); }
  }

  return <Modal open onOpenChange={open => !open && !busy && onClose()} title={title}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button type="submit" form="catalog-form" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <form id="catalog-form" onSubmit={submit} noValidate className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <Field label={t("Name (English)")} required error={errors.name}>{p => <TextInput {...p} value={en} onChange={e => setEn(e.target.value)} />}</Field>
      <Field label={t("Name (Arabic)")}>{p => <TextInput {...p} dir="rtl" lang="ar" value={ar} onChange={e => setAr(e.target.value)} />}</Field>
      {editing.kind === "major" && <Field label={t("Faculty")} required error={errors.faculty_id}>{p =>
        <SelectInput {...p} value={facultyId} onChange={e => setFacultyId(e.target.value)} options={faculties.filter(f => f.status === "active" || f.id === facultyId).map(f => ({ value: f.id, label: pick(f.name) }))} />}</Field>}
    </form>
  </Modal>;
}
