"use client";
import { useState } from "react";
import { CalendarRange, Pencil, Plus, Star } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { announceCurrentTermChange } from "@/components/layout/academic-term";
import { SEMESTERS, termLabel } from "@/lib/academic-term";
import { adminApi, type Semester, type Term } from "./api";
import { SEMESTER_LABEL } from "./courses";
import { invalidateLookups } from "./lookups";
import { useAdmin } from "./session";
import { Confirm, DataTable, Field, LoadState, Modal, Muted, SelectInput, TextInput, Toggle, toast, useErrorText, useResource, type Column } from "./ui";

const STATUS_TONE: Record<Term["status"], "success" | "brand" | "neutral" | "warning"> = { active: "success", upcoming: "brand", completed: "neutral", archived: "warning" };
const STATUS_LABEL: Record<Term["status"], string> = { active: "Active", upcoming: "Upcoming", completed: "Completed", archived: "Archived" };

export function TermsPage() {
  const { t, num, date, can, language } = useAdmin();
  const { data, error, loading, reload } = useResource(() => adminApi.terms(), []);
  const [editing, setEditing] = useState<Term | "new" | null>(null);
  const [current, setCurrent] = useState<Term | null>(null);
  const errorText = useErrorText();
  const manage = can("admin.courses.manage");
  const saved = () => { invalidateLookups(); reload(); };

  async function makeCurrent() {
    if (!current) return;
    try { await adminApi.setCurrentTerm(current.id); announceCurrentTermChange(); toast.success(t("Current term updated.")); saved(); }
    catch (e) { toast.error(errorText(e).message); throw e; }
  }

  const columns: Column<Term>[] = [
    { key: "name", header: t("Term"), primary: true, cell: term => <span className="flex flex-wrap items-center gap-2 font-medium">{termLabel(term, language)}{term.is_current && <Badge tone="brand"><Star aria-hidden="true" />{t("Current term")}</Badge>}</span> },
    { key: "code", header: t("Code"), cell: term => <span dir="ltr" className="font-mono text-xs">{term.code}</span> },
    { key: "year", header: t("Academic year"), cell: term => <span dir="ltr">{term.academic_year}</span> },
    { key: "dates", header: t("Dates"), cell: term => `${date(term.starts_on)} – ${date(term.ends_on)}` },
    { key: "registration", header: t("Registration"), hideOnMobile: true, cell: term => term.registration_opens_on || term.registration_closes_on
      ? `${date(term.registration_opens_on) || "…"} – ${date(term.registration_closes_on) || "…"}` : <Muted>—</Muted> },
    { key: "enrollment", header: t("Enrollment"), cell: term => term.enrollment_open ? <Badge tone="success">{t("Open")}</Badge> : <Badge tone="neutral">{t("Closed")}</Badge> },
    { key: "courses", header: t("Courses"), cell: term => <span className="tabular-nums">{num(term.courses)}</span> },
    { key: "status", header: t("Status"), cell: term => <Badge tone={STATUS_TONE[term.status]}>{t(STATUS_LABEL[term.status])}</Badge> },
    ...(manage ? [{ key: "actions", header: t("Actions"), cell: (term: Term) => <div className="flex gap-1">
      <Button size="sm" variant="ghost" onClick={() => setEditing(term)} aria-label={`${t("Edit")} ${termLabel(term, language)}`}><Pencil aria-hidden="true" /></Button>
      {!term.is_current && term.status !== "archived" && <Button size="sm" variant="ghost" onClick={() => setCurrent(term)}>{t("Set as current")}</Button>}
    </div> }] : []),
  ];

  return <>
    <PageHeader eyebrow={<><CalendarRange className="size-3.5" aria-hidden="true" />{t("Academic Management")}</>} title={t("Academic Terms")}
      description={t("Semesters and their registration windows. Courses are placed in a term from the course form.")}
      actions={manage && <Button onClick={() => setEditing("new")}><Plus aria-hidden="true" />{t("Add term")}</Button>} />
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      <section className="rounded-xl border border-border bg-card shadow-card">
        <DataTable caption={t("Academic Terms")} columns={columns} rows={data ?? []} rowKey={term => term.id} empty={t("No academic terms yet.")} />
      </section>
    </LoadState>
    {editing && <TermForm term={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={saved} />}
    {current && <Confirm open onOpenChange={open => !open && setCurrent(null)} onConfirm={makeCurrent} confirmLabel={t("Set as current")}
      title={t("Make {name} the current term?", { name: termLabel(current, language) })}
      description={t("Only one term can be current. The previous current term keeps its data.")} />}
  </>;
}

/** Usual dates for a semester, only to prefill an empty form; the administrator can change them. */
function suggestedDates(semester: Semester, year: number) {
  if (semester === "fall") return { starts_on: `${year}-09-01`, ends_on: `${year + 1}-01-31` };
  if (semester === "spring") return { starts_on: `${year}-02-01`, ends_on: `${year}-06-15` };
  return { starts_on: `${year}-07-01`, ends_on: `${year}-08-31` };
}

function TermForm({ term, onClose, onSaved }: { term?: Term; onClose: () => void; onSaved: () => void }) {
  const { t, num, language } = useAdmin();
  const errorText = useErrorText();
  const locked = !!term && term.courses > 0;
  const thisYear = new Date().getFullYear();
  const yearOptions = Array.from(new Set([...(term ? [term.year] : []), ...Array.from({ length: 6 }, (_, i) => thisYear - 2 + i)])).sort((a, b) => a - b);
  const [v, setV] = useState({
    semester: (term?.semester ?? "") as Semester | "", year: term ? String(term.year) : "",
    starts_on: term?.starts_on ?? "", ends_on: term?.ends_on ?? "", registration_opens_on: term?.registration_opens_on ?? "",
    registration_closes_on: term?.registration_closes_on ?? "", status: term?.status ?? "upcoming",
  });
  const [enrollmentOpen, setEnrollmentOpen] = useState(term?.enrollment_open ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV(x => ({ ...x, [key]: e.target.value }));
  const choose = (key: "semester" | "year") => (e: React.ChangeEvent<HTMLSelectElement>) => setV(x => {
    const next = { ...x, [key]: e.target.value };
    return next.semester && next.year && !x.starts_on && !x.ends_on ? { ...next, ...suggestedDates(next.semester as Semester, Number(next.year)) } : next;
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!v.semester) next.semester = t("Choose the semester.");
    if (!v.year) next.year = t("Choose the academic year.");
    if (!v.starts_on) next.starts_on = t("This field is required.");
    if (!v.ends_on) next.ends_on = t("This field is required.");
    else if (v.starts_on && v.ends_on <= v.starts_on) next.ends_on = t("The term must end after it starts.");
    if (v.registration_opens_on && v.registration_closes_on && v.registration_closes_on < v.registration_opens_on) next.registration_closes_on = t("Registration must close after it opens.");
    setErrors(next);
    if (Object.keys(next).length || busy) return;
    setBusy(true); setSummary(null);
    const body: Record<string, unknown> = {
      starts_on: v.starts_on, ends_on: v.ends_on,
      registration_opens_on: v.registration_opens_on || null, registration_closes_on: v.registration_closes_on || null,
      status: v.status, enrollment_open: enrollmentOpen,
      ...(locked ? {} : { semester: v.semester, year: Number(v.year) }),
    };
    try {
      if (term) await adminApi.updateTerm(term.id, body); else await adminApi.createTerm(body);
      if (term?.is_current) announceCurrentTermChange();
      toast.success(term ? t("Changes saved.") : t("Created."));
      onSaved(); onClose();
    } catch (e) { const text = errorText(e); setErrors(text.fields); setSummary(text.message); } finally { setBusy(false); }
  }

  const preview = v.semester && v.year ? termLabel({ semester: v.semester, year: Number(v.year) }, language) : null;
  return <Modal open onOpenChange={open => !open && !busy && onClose()} wide title={term ? t("Edit term") : t("Add term")}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button type="submit" form="term-form" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <form id="term-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink sm:col-span-2">{summary}</p>}
      <Field label={t("Semester")} required error={errors.semester ?? errors.term} hint={locked ? t("This term has {n} courses, so its semester and year cannot change.", { n: num(term!.courses) }) : undefined}>{p =>
        <SelectInput {...p} value={v.semester} onChange={choose("semester")} disabled={locked} placeholder={t("Choose a semester")}
          options={SEMESTERS.map(sem => ({ value: sem, label: t(SEMESTER_LABEL[sem]) }))} />}</Field>
      <Field label={t("Academic year")} required error={errors.year}>{p =>
        <SelectInput {...p} value={v.year} onChange={choose("year")} disabled={locked} placeholder={t("Choose a year")}
          options={yearOptions.map(y => ({ value: String(y), label: String(y) }))} />}</Field>
      {preview && <p className="text-sm text-muted-foreground sm:col-span-2">{t("This term will be shown as {term}.", { term: preview })}</p>}
      <Field label={t("Starts on")} required error={errors.starts_on}>{p => <TextInput {...p} type="date" value={v.starts_on} onChange={set("starts_on")} />}</Field>
      <Field label={t("Ends on")} required error={errors.ends_on}>{p => <TextInput {...p} type="date" value={v.ends_on} onChange={set("ends_on")} />}</Field>
      <Field label={t("Registration opens")} error={errors.registration_opens_on}>{p => <TextInput {...p} type="date" value={v.registration_opens_on} onChange={set("registration_opens_on")} />}</Field>
      <Field label={t("Registration closes")} error={errors.registration_closes_on}>{p => <TextInput {...p} type="date" value={v.registration_closes_on} onChange={set("registration_closes_on")} />}</Field>
      <Field label={t("Status")} error={errors.status}>{p => <SelectInput {...p} value={v.status} onChange={set("status")}
        options={(Object.keys(STATUS_LABEL) as Term["status"][]).filter(s => !(term?.is_current && s === "archived")).map(s => ({ value: s, label: t(STATUS_LABEL[s]) }))} />}</Field>
      <div className="self-end"><Toggle checked={enrollmentOpen} onChange={setEnrollmentOpen} label={t("Enrollment open")} /></div>
    </form>
  </Modal>;
}
