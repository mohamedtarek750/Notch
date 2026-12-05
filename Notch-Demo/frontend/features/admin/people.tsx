"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, GraduationCap, HeartHandshake, Plus, UserRound } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminApi, PEOPLE_PATH, type Person, type PersonDetail, type PersonRole } from "./api";
import { invalidateLookups, useCatalog, useCourseOptions, useCurricula, usePeopleOptions } from "./lookups";
import { useAdmin } from "./session";
import {
  DataTable, Field, FilterSelect, Modal, MultiPicker, Muted, Pagination, SecretReveal, SelectInput, StatusBadge, TextInput, Toggle, Toolbar,
  toast, useErrorText, useListState, useResource, type Column,
} from "./ui";

const TITLES: Record<PersonRole, string> = { student: "Students", instructor: "Instructors", advisor: "Advisors" };
const PORTALS: Record<PersonRole, string> = { student: "Student Portal", instructor: "Instructor Portal", advisor: "Advisor Portal" };
const ADD: Record<PersonRole, string> = { student: "Add student", instructor: "Add instructor", advisor: "Add advisor" };
const ID_LABEL: Record<PersonRole, string> = { student: "Student ID", instructor: "Instructor ID", advisor: "Advisor ID" };
const EMPTY: Record<PersonRole, string> = { student: "No students match these filters.", instructor: "No instructors match these filters.", advisor: "No advisors match these filters." };
const ICONS = { student: GraduationCap, instructor: UserRound, advisor: HeartHandshake };


/** Undergraduate study years (the backend accepts 1 to 4). */
const STUDY_YEARS = [1, 2, 3, 4];
export function PeopleList({ role }: { role: PersonRole }) {
  const { t, pick, num, can, language } = useAdmin();
  const params = useSearchParams();
  const list = useListState({ status: params.get("status") ?? "", faculty_id: "", major_id: "", academic_year: "", course_id: params.get("course_id") ?? "", advisor_id: params.get("advisor_id") ?? "" });
  const { data, error, loading, reload } = useResource(() => adminApi.people(role, { ...list.query, lang: language }), [role, list.query, language]);
  const [creating, setCreating] = useState(params.get("new") === "1" && can("admin.users.create"));
  const catalog = useCatalog();
  const courses = useCourseOptions();
  const advisors = usePeopleOptions("advisor", role === "student");
  const errorText = useErrorText();
  const Icon = ICONS[role];
  useClearNewParam();

  const majors = useMemo(() => (catalog?.faculties ?? []).flatMap(f => f.majors).filter(m => !list.filters.faculty_id || m.faculty_id === list.filters.faculty_id), [catalog, list.filters.faculty_id]);
  const columns: Column<Person>[] = [
    { key: "name", header: t("Full name"), sortKey: "name", primary: true, cell: p => <Link href={`/admin/${PEOPLE_PATH[role]}/${encodeURIComponent(p.id)}`} className="group flex min-w-0 items-center gap-3 outline-none">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-brand-2" aria-hidden="true">{initials(pick(p.name))}</span>
      <span className="min-w-0"><span className="block truncate font-medium text-foreground group-hover:text-primary group-focus-visible:underline">{pick(p.name)}</span>
        <span className="block truncate text-xs text-muted-foreground" dir="ltr">{p.email ?? t("No login")}</span></span>
    </Link> },
    { key: "id", header: t(ID_LABEL[role]), sortKey: "institution_id", cell: p => p.institution_id ? <span dir="ltr" className="font-mono text-xs">{p.institution_id}</span> : <Muted>—</Muted> },
    { key: "faculty", header: t("Faculty"), cell: p => p.faculty ? pick(p.faculty.name) : <Muted>—</Muted>, hideOnMobile: true },
    { key: "major", header: t("Department / Major"), cell: p => p.major ? pick(p.major.name) : <Muted>—</Muted> },
    ...(role === "student" ? [{ key: "year", header: t("Academic year"), sortKey: "academic_year", cell: (p: Person) => p.academic_year ? t("Year {n}", { n: num(p.academic_year) }) : <Muted>—</Muted> }] : []),
    ...(role !== "advisor" ? [{ key: "courses", header: t(role === "student" ? "Enrolled courses" : "Assigned courses"), sortKey: "courses", cell: (p: Person) => p.courses.length
      ? <div className="flex flex-wrap gap-1">{p.courses.slice(0, 3).map(c => <Badge key={c.id} tone="outline" title={pick(c.title)}>{c.code}</Badge>)}{p.courses.length > 3 && <Badge tone="neutral">+{num(p.courses.length - 3)}</Badge>}</div>
      : <Muted>{t("None")}</Muted> }] : []),
    ...(role === "student" ? [{ key: "advisor", header: t("Assigned advisor"), cell: (p: Person) => p.advisors?.length ? p.advisors.map(a => pick(a.name)).join("، ") : <Badge tone="warning">{t("No advisor")}</Badge> }] : []),
    ...(role !== "student" ? [{ key: "students", header: t(role === "advisor" ? "Caseload" : "Number of students"), sortKey: "students", cell: (p: Person) => <span className="tabular-nums">{num(p.student_count ?? 0)}</span> }] : []),
    { key: "status", header: t("Account status"), sortKey: "status", cell: p => <StatusBadge status={p.status} /> },
    { key: "actions", header: t("Actions"), hideOnMobile: true, className: "text-end", cell: p => <Button asChild size="sm" variant="ghost"><Link href={`/admin/${PEOPLE_PATH[role]}/${encodeURIComponent(p.id)}`}>{t("View")}</Link></Button> },
  ];

  return <>
    <PageHeader eyebrow={<><Icon className="size-3.5" aria-hidden="true" />{t("User Management")}</>} title={t(TITLES[role])}
      description={t("Every row is read from the Notch database. Changes here apply to the {portal} immediately.", { portal: t(PORTALS[role]) })}
      actions={<>
        {can("admin.reports.view") && <Button variant="outline" asChild><a href={adminApi.exportUrl(PEOPLE_PATH[role])} download><Download aria-hidden="true" />{t("Export CSV")}</a></Button>}
        {can("admin.users.create") && <Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t(ADD[role])}</Button>}
      </>} />
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={t(TITLES[role])}>
      <Toolbar search={list.search} onSearch={list.setSearch} placeholder={t("Search name, email or ID")}
        actions={list.active && <Button size="sm" variant="ghost" onClick={list.clear}>{t("Clear filters")}</Button>}>
        <FilterSelect label={t("Status")} value={list.filters.status} onChange={v => list.setFilter("status", v)}
          options={[{ value: "active", label: t("Active") }, { value: "inactive", label: t("Inactive") }, { value: "no_account", label: t("No login") }]} />
        <FilterSelect label={t("Faculty")} value={list.filters.faculty_id} onChange={v => { list.setFilter("faculty_id", v); list.setFilter("major_id", ""); }}
          options={(catalog?.faculties ?? []).map(f => ({ value: f.id, label: pick(f.name) }))} />
        <FilterSelect label={t("Major")} value={list.filters.major_id} onChange={v => list.setFilter("major_id", v)} options={majors.map(m => ({ value: m.id, label: pick(m.name) }))} />
        {role === "student" && <FilterSelect label={t("Academic year")} value={list.filters.academic_year} onChange={v => list.setFilter("academic_year", v)}
          options={STUDY_YEARS.map(n => ({ value: String(n), label: t("Year {n}", { n: num(n) }) }))} />}
        {role !== "advisor" && <FilterSelect label={t("Course")} value={list.filters.course_id} onChange={v => list.setFilter("course_id", v)}
          options={(courses ?? []).map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}` }))} />}
        {role === "student" && <FilterSelect label={t("Advisor")} value={list.filters.advisor_id} onChange={v => list.setFilter("advisor_id", v)}
          options={[{ value: "none", label: t("No advisor") }, ...(advisors ?? []).map(a => ({ value: a.id, label: pick(a.name) }))]} />}
      </Toolbar>
      {error ? <p role="alert" className="m-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{errorText(error).message} <button className="underline" onClick={reload}>{t("Retry")}</button></p>
        : <DataTable caption={t(TITLES[role])} columns={columns} rows={data?.items ?? []} rowKey={p => p.id} loading={loading && !data} empty={t(EMPTY[role])}
          sort={list.sort} onSort={list.toggleSort} />}
      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={list.setPage} onPageSize={list.setPageSize} />}
    </section>
    {creating && <PersonForm role={role} open={creating} onOpenChange={setCreating} onSaved={() => { invalidateLookups(); reload(); }} />}
  </>;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();

/** Create (no `person`) or edit a person. Creating goes through the backend provisioning service. */
export function PersonForm({ role, open, onOpenChange, onSaved, person }: { role: PersonRole; open: boolean; onOpenChange: (open: boolean) => void; onSaved: (detail?: PersonDetail) => void; person?: PersonDetail }) {
  const { t, pick, num } = useAdmin();
  const editing = !!person;
  const catalog = useCatalog(open);
  const courses = useCourseOptions(open && !editing);
  const advisors = usePeopleOptions("advisor", open && !editing && role === "student");
  const students = usePeopleOptions("student", open && !editing && role === "advisor");
  const curricula = useCurricula(open && !editing && role === "student");
  const errorText = useErrorText();
  const [values, setValues] = useState({
    name_en: person?.name.en ?? "", name_ar: person?.name.ar ?? "", email: person?.email ?? "", institution_id: person?.institution_id ?? "",
    faculty_id: person?.faculty?.id ?? "", major_id: person?.major?.id ?? "", academic_year: person?.academic_year ? String(person.academic_year) : "",
    password: "", advisor_id: "", curriculum: "",
  });
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [canReview, setCanReview] = useState(true);
  const [canPublish, setCanPublish] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues(v => ({ ...v, [key]: event.target.value }));
  const majors = (catalog?.faculties ?? []).flatMap(f => f.majors).filter(m => m.status === "active" && (!values.faculty_id || m.faculty_id === values.faculty_id));

  function validate() {
    const next: Record<string, string> = {};
    if (!values.name_en.trim()) next.name_en = t("This field is required.");
    if (!values.email.trim()) next.email = t("This field is required.");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) next.email = t("Enter a valid email address.");
    if (values.institution_id && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(values.institution_id)) next.institution_id = t("Use letters, numbers, dots, dashes or underscores.");
    if (values.password && values.password.length < 8) next.password = t("The password does not meet the password rules.");
    setErrors(next);
    return !Object.keys(next).length;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !validate()) return;
    setBusy(true); setSummary(null);
    const profile: Record<string, unknown> = {
      name_en: values.name_en.trim(), name_ar: values.name_ar.trim(), email: values.email.trim(), institution_id: values.institution_id.trim(),
      faculty_id: values.faculty_id, major_id: values.major_id,
      ...(role === "student" ? { academic_year: values.academic_year ? Number(values.academic_year) : null } : {}),
    };
    try {
      if (editing) {
        const detail = await adminApi.updatePerson(role, person!.id, profile);
        toast.success(t("Changes saved."));
        onSaved(detail);
        onOpenChange(false);
      } else {
        const [major, version] = values.curriculum.split("@");
        const body: Record<string, unknown> = {
          ...profile, ...(values.password ? { password: values.password } : {}),
          ...(role === "student" ? { course_ids: courseIds, advisor_id: values.advisor_id || undefined, curriculum: values.curriculum ? { major_id: major, version: Number(version) } : undefined } : {}),
          ...(role === "instructor" ? { courses: courseIds.map(course_id => ({ course_id, can_review: canReview, can_publish: canPublish })) } : {}),
          ...(role === "advisor" ? { student_ids: studentIds } : {}),
        };
        const result = await adminApi.createPerson(role, body);
        toast.success(t("Account created."));
        onSaved(result.person);
        if (result.temporary_password) setSecret(result.temporary_password);
        else onOpenChange(false);
      }
    } catch (e) {
      const text = errorText(e);
      setErrors(text.fields); setSummary(text.message);
    } finally { setBusy(false); }
  }

  const title = editing ? t("Edit profile") : t(ADD[role]);
  if (secret) return <Modal open={open} onOpenChange={onOpenChange} title={t("Account created.")} footer={<Button onClick={() => onOpenChange(false)}>{t("Close")}</Button>}>
    <SecretReveal secret={secret} />
  </Modal>;
  return <Modal open={open} onOpenChange={next => !busy && onOpenChange(next)} title={title} wide
    footer={<><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{t("Cancel")}</Button>
      <Button type="submit" form="person-form" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : editing ? t("Save changes") : t("Create the account")}</Button></>}>
    <form id="person-form" onSubmit={submit} noValidate className="space-y-6">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">{t("Personal information")}</legend>
        <Field label={t("Name (English)")} required error={errors.name_en}>{p => <TextInput {...p} value={values.name_en} onChange={set("name_en")} autoComplete="off" />}</Field>
        <Field label={t("Name (Arabic)")} error={errors.name_ar}>{p => <TextInput {...p} dir="rtl" lang="ar" value={values.name_ar} onChange={set("name_ar")} autoComplete="off" />}</Field>
        <Field label={t("University email")} required error={errors.email}>{p => <TextInput {...p} type="email" dir="ltr" value={values.email} onChange={set("email")} autoComplete="off" />}</Field>
        <Field label={t(ID_LABEL[role])} error={errors.institution_id}>{p => <TextInput {...p} dir="ltr" value={values.institution_id} onChange={set("institution_id")} autoComplete="off" />}</Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">{t("Academic information")}</legend>
        <Field label={t("Faculty")} error={errors.faculty_id}>{p => <SelectInput {...p} value={values.faculty_id} onChange={e => setValues(v => ({ ...v, faculty_id: e.target.value, major_id: "" }))} placeholder={t("Not set")}
          options={(catalog?.faculties ?? []).filter(f => f.status === "active").map(f => ({ value: f.id, label: pick(f.name) }))} />}</Field>
        <Field label={t("Department / Major")} error={errors.major_id}>{p => <SelectInput {...p} value={values.major_id} onChange={set("major_id")} placeholder={t("Not set")} options={majors.map(m => ({ value: m.id, label: pick(m.name) }))} />}</Field>
        {role === "student" && <Field label={t("Academic year")} error={errors.academic_year}>{p => <SelectInput {...p} value={values.academic_year} onChange={set("academic_year")} placeholder={t("Not set")}
          options={STUDY_YEARS.map(n => ({ value: String(n), label: t("Year {n}", { n: num(n) }) }))} />}</Field>}
        {role === "student" && !editing && <Field label={t("Assigned curriculum")} error={errors.curriculum}>{p => <SelectInput {...p} value={values.curriculum} onChange={set("curriculum")} placeholder={t("Not set")}
          options={(curricula?.releases ?? []).map(r => ({ value: `${r.major_id}@${r.version}`, label: `${r.label} · ${t("Version {n}", { n: num(r.version) })}` }))} />}</Field>}
      </fieldset>
      {!editing && role === "student" && <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Assigned advisor")} error={errors.advisor_id}>{p => <SelectInput {...p} value={values.advisor_id} onChange={set("advisor_id")} placeholder={t("None")}
          options={(advisors ?? []).filter(a => a.status === "active").map(a => ({ value: a.id, label: pick(a.name) }))} />}</Field>
        <div className="space-y-1.5"><p className="text-sm font-medium">{t("Initial course enrollment")}</p>
          <MultiPicker label={t("Choose courses")} value={courseIds} onChange={setCourseIds} loading={!courses}
            options={(courses ?? []).filter(c => c.status === "active").map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}`, detail: c.major ? pick(c.major.name) : undefined }))} /></div>
      </div>}
      {!editing && role === "instructor" && <div className="space-y-3">
        <p className="text-sm font-medium">{t("Assigned courses")}</p>
        <MultiPicker label={t("Choose courses")} value={courseIds} onChange={setCourseIds} loading={!courses}
          options={(courses ?? []).filter(c => c.status === "active").map(c => ({ value: c.id, label: `${c.code} · ${pick(c.title)}`, detail: c.major ? pick(c.major.name) : undefined }))} />
        <div className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2">
          <Toggle checked={canReview} onChange={setCanReview} label={t("Can review")} />
          <Toggle checked={canPublish} onChange={setCanPublish} label={t("Can publish")} />
          <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">{t("Review lets the instructor approve materials and questions; publish lets them release graphs and question banks.")}</p>
        </div>
      </div>}
      {!editing && role === "advisor" && <div className="space-y-1.5"><p className="text-sm font-medium">{t("Initial student assignments")}</p>
        <MultiPicker label={t("Choose students")} value={studentIds} onChange={setStudentIds} loading={!students}
          options={(students ?? []).map(s => ({ value: s.id, label: pick(s.name), detail: [s.institution_id, s.email].filter(Boolean).join(" · ") }))} /></div>}
      {!editing && <Field label={t("Initial password")} hint={t("Leave empty to generate a temporary password.")} error={errors.password}>
        {p => <TextInput {...p} type="password" dir="ltr" value={values.password} onChange={set("password")} autoComplete="new-password" />}</Field>}
    </form>
  </Modal>;
}

/** Keeps a "?new=1" deep link from reopening the form after the first render. */
export function useClearNewParam() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("new")) { url.searchParams.delete("new"); window.history.replaceState(null, "", url); }
  }, []);
}
