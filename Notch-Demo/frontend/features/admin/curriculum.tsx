"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, BookMarked, CheckCircle2, FileText, Plus, Send } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminApi, type CurriculumContent, type CurriculumDraft, type CurriculumList } from "./api";
import { invalidateLookups, useCatalog } from "./lookups";
import { useAdmin } from "./session";
import { Confirm, Field, LoadState, Modal, Muted, Panel, SelectInput, TextArea, Toggle, toast, useErrorText, useResource } from "./ui";

/** Curriculum drafts and published versions per major. Publishing is always an explicit admin step. */
export function CurriculumPage() {
  const { t, pick, date, num } = useAdmin();
  const { data, error, loading, reload } = useResource(() => adminApi.curricula(), []);
  const catalog = useCatalog();
  const [openDraft, setOpenDraft] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<{ majorId: string; version: number } | null>(null);
  const majors = useMemo(() => new Map((catalog?.faculties ?? []).flatMap(f => f.majors).map(m => [m.id, m])), [catalog]);
  const majorName = (id: string) => majors.get(id) ? pick(majors.get(id)!.name) : id;
  const groups = useMemo(() => groupByMajor(data), [data]);
  const refresh = () => { invalidateLookups(); reload(); };

  return <>
    <PageHeader eyebrow={<><BookMarked className="size-3.5" aria-hidden="true" />{t("Academic Management")}</>} title={t("Curriculum")}
      description={t("Study plans per major. Students see a curriculum only after it is published and assigned to them.")}
      actions={<Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t("New draft")}</Button>} />
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && (groups.length ? <div className="space-y-6">
        {groups.map(group => <Panel key={group.majorId} title={majorName(group.majorId)}
          description={group.releases.length ? t("Latest published version: {n}", { n: num(group.releases[group.releases.length - 1].version) }) : t("Not published yet")}>
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t("Drafts")}</h3>
              {group.drafts.length ? <ul className="space-y-2">
                {group.drafts.map(d => <li key={d.draft_id}>
                  <button type="button" onClick={() => setOpenDraft(d.draft_id)} className="flex w-full items-center gap-3 rounded-lg border border-border p-3 text-start text-sm outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
                    <FileText className="size-4 shrink-0 text-brand-2" aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.label}</span>
                      <span className="text-xs text-muted-foreground">{t("Revision {n}", { n: num(d.revision) })} · {date(d.created_at, true)}</span></span>
                    {d.published_version ? <Badge tone="success">{t("Published as v{n}", { n: num(d.published_version) })}</Badge> : <Badge tone="neutral">{t("Draft")}</Badge>}
                  </button>
                </li>)}
              </ul> : <Muted>{t("No drafts.")}</Muted>}
            </div>
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t("Published versions")}</h3>
              {group.releases.length ? <ul className="space-y-2">
                {[...group.releases].reverse().map(r => <li key={r.version}>
                  <button type="button" onClick={() => setViewing({ majorId: r.major_id, version: r.version })} className="flex w-full items-center gap-3 rounded-lg border border-border p-3 text-start text-sm outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
                    <CheckCircle2 className="size-4 shrink-0 text-success-ink" aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">v{r.version} · {r.label}</span>
                      <span className="text-xs text-muted-foreground">{date(r.published_at, true)}</span></span>
                  </button>
                </li>)}
              </ul> : <Muted>{t("Nothing published yet.")}</Muted>}
            </div>
          </div>
        </Panel>)}
      </div> : <EmptyState title={t("No curricula yet.")} description={t("Create a draft for a major, review it, then publish it.")} />)}
    </LoadState>
    {creating && <NewDraft data={data} onClose={() => setCreating(false)} onCreated={draft => { refresh(); setOpenDraft(draft.draft_id); }} />}
    {openDraft && <DraftEditor draftId={openDraft} majorName={majorName} onClose={() => setOpenDraft(null)} onChanged={refresh} />}
    {viewing && <ReleaseViewer {...viewing} majorName={majorName} onClose={() => setViewing(null)} />}
  </>;
}

type Group = { majorId: string; drafts: CurriculumList["drafts"]; releases: CurriculumList["releases"] };
function groupByMajor(data: CurriculumList | null): Group[] {
  if (!data) return [];
  const map = new Map<string, Group>();
  const get = (id: string) => map.get(id) ?? map.set(id, { majorId: id, drafts: [], releases: [] }).get(id)!;
  for (const d of data.drafts) get(d.major_id).drafts.push(d);
  for (const r of data.releases) get(r.major_id).releases.push(r);
  return [...map.values()];
}

function emptyCurriculum(majorId: string, label: string): CurriculumContent {
  return { majorId, label, levels: [{ level: 1, label: "Level 1", terms: [{ label: "Term 1", courses: [] }] }], electiveGroups: [] };
}

function NewDraft({ data, onClose, onCreated }: { data: CurriculumList | null; onClose: () => void; onCreated: (draft: CurriculumDraft) => void }) {
  const { t, pick } = useAdmin();
  const catalog = useCatalog();
  const errorText = useErrorText();
  const [majorId, setMajorId] = useState("");
  const [label, setLabel] = useState("");
  const [base, setBase] = useState("empty");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const releases = (data?.releases ?? []).filter(r => r.major_id === majorId);
  const majors = (catalog?.faculties ?? []).flatMap(f => f.majors.filter(m => m.status === "active").map(m => ({ value: m.id, label: `${pick(f.name)} · ${pick(m.name)}` })));

  async function submit() {
    if (!majorId || !label.trim() || busy) return;
    setBusy(true); setSummary(null);
    try {
      let content = emptyCurriculum(majorId, label.trim());
      if (base !== "empty") {
        const release = await adminApi.release(majorId, Number(base));
        content = { ...release.curriculum, label: label.trim() };
      }
      const draft = await adminApi.createDraft(content);
      toast.success(t("Draft created."));
      onCreated(draft); onClose();
    } catch (e) { setSummary(errorText(e).message); } finally { setBusy(false); }
  }

  return <Modal open onOpenChange={open => !open && !busy && onClose()} title={t("New draft")}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button onClick={submit} disabled={busy || !majorId || !label.trim()} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Create draft")}</Button></>}>
    <div className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      <Field label={t("Major")} required>{p => <SelectInput {...p} value={majorId} onChange={e => { setMajorId(e.target.value); setBase("empty"); }} placeholder={t("Choose a major")} options={majors} />}</Field>
      <Field label={t("Label")} required hint={t("For example: 2026 study plan")}>{p => <input {...p} value={label} onChange={e => setLabel(e.target.value)} className="min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring" />}</Field>
      <Field label={t("Start from")}>{p => <SelectInput {...p} value={base} onChange={e => setBase(e.target.value)}
        options={[{ value: "empty", label: t("An empty plan") }, ...releases.map(r => ({ value: String(r.version), label: t("Published version {n}", { n: r.version }) }))]} />}</Field>
    </div>
  </Modal>;
}

function CurriculumOutline({ curriculum }: { curriculum: CurriculumContent }) {
  const { t, num } = useAdmin();
  return <div className="space-y-4">
    {curriculum.levels.map(level => <section key={level.level} className="rounded-lg border border-border p-3">
      <h4 className="mb-2 text-sm font-semibold">{level.label || t("Level {n}", { n: num(level.level) })}</h4>
      <div className="grid gap-3 md:grid-cols-2">
        {level.terms.map((term, index) => <div key={index}>
          <p className="mb-1 text-xs font-semibold text-muted-foreground">{term.label}</p>
          {term.courses.length ? <ul className="space-y-1 text-sm">
            {term.courses.map(course => <li key={course.code} className="flex gap-2">
              <span dir="ltr" className="font-mono text-xs">{course.code}</span><span className="min-w-0 flex-1">{course.title}</span>
              {course.creditHours != null && <span className="tabular-nums text-xs text-muted-foreground">{num(course.creditHours)}</span>}
            </li>)}
          </ul> : <Muted>{t("No courses.")}</Muted>}
        </div>)}
      </div>
    </section>)}
    {curriculum.electiveGroups.length > 0 && <section className="rounded-lg border border-border p-3">
      <h4 className="mb-2 text-sm font-semibold">{t("Elective groups")}</h4>
      <ul className="space-y-1 text-sm">{curriculum.electiveGroups.map(g => <li key={g.code}><span dir="ltr" className="font-mono text-xs">{g.code}</span> {g.title} · {t("{n} options", { n: num(g.options.length) })}</li>)}</ul>
    </section>}
  </div>;
}

function DraftEditor({ draftId, majorName, onClose, onChanged }: { draftId: string; majorName: (id: string) => string; onClose: () => void; onChanged: () => void }) {
  const { t, num } = useAdmin();
  const errorText = useErrorText();
  const { data, error, loading, reload, setData } = useResource(() => adminApi.draft(draftId), [draftId]);
  const [mode, setMode] = useState<"outline" | "source">("outline");
  const [source, setSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [acknowledge, setAcknowledge] = useState(false);
  const text = source ?? (data ? JSON.stringify(data.curriculum, null, 2) : "");

  async function save() {
    if (!data || busy) return;
    let parsed: CurriculumContent;
    try { parsed = JSON.parse(text); } catch { setSummary(t("The curriculum is not valid JSON.")); return; }
    setBusy(true); setSummary(null);
    try {
      const next = await adminApi.reviseDraft(draftId, data.revision, parsed);
      setData(next); setSource(null); setMode("outline");
      toast.success(t("Saved as revision {n}.", { n: num(next.revision) }));
      onChanged();
    } catch (e) { setSummary(errorText(e).message); } finally { setBusy(false); }
  }

  async function publish() {
    if (!data) return;
    try {
      const result = await adminApi.publishDraft(draftId, data.revision, acknowledge);
      toast.success(t("Published as version {n}.", { n: num(result.version) }));
      onChanged(); reload();
    } catch (e) { toast.error(errorText(e).message); throw e; }
  }

  const dirty = source !== null && data !== null && source !== JSON.stringify(data.curriculum, null, 2);
  return <Modal open onOpenChange={open => !open && !busy && onClose()} wide title={data ? `${data.curriculum.label} · ${majorName(data.curriculum.majorId)}` : t("Curriculum draft")}
    description={data ? t("Revision {n}", { n: num(data.revision) }) : undefined}
    footer={data && <>
      <Button variant="outline" onClick={onClose} disabled={busy}>{t("Close")}</Button>
      {mode === "source" && <Button variant="outline" onClick={save} disabled={busy || !dirty} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save revision")}</Button>}
      {!data.published_version && <Button onClick={() => setPublishing(true)} disabled={busy || dirty || data.blocking.length > 0}><Send aria-hidden="true" />{t("Publish")}</Button>}
    </>}>
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && <div className="space-y-4">
        {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
        {data.published_version && <p className="rounded-lg bg-success-soft p-3 text-sm text-success-ink">{t("This revision is published as version {n}. Save a change to start a new revision.", { n: num(data.published_version) })}</p>}
        {data.issues.length > 0 && <ul className="space-y-1 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-ink">
          {data.issues.map((issue, i) => <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span><Badge tone={data.blocking.includes(issue.code) ? "danger" : "warning"}>{data.blocking.includes(issue.code) ? t("Blocking") : t("Warning")}</Badge> {issue.message}{issue.path && <span dir="ltr" className="ms-1 font-mono text-xs">({issue.path})</span>}</span></li>)}
        </ul>}
        <div role="tablist" className="flex gap-2">
          <Button size="sm" variant={mode === "outline" ? "default" : "outline"} role="tab" aria-selected={mode === "outline"} onClick={() => setMode("outline")} disabled={dirty}>{t("Outline")}</Button>
          <Button size="sm" variant={mode === "source" ? "default" : "outline"} role="tab" aria-selected={mode === "source"} onClick={() => setMode("source")}>{t("Edit source")}</Button>
        </div>
        {mode === "outline" ? <CurriculumOutline curriculum={data.curriculum} />
          : <Field label={t("Curriculum (JSON)")} hint={t("Edit levels, terms, courses and elective groups. Saving creates a new revision.")}>{p =>
            <TextArea {...p} dir="ltr" spellCheck={false} rows={18} className="font-mono text-xs" value={text} onChange={e => setSource(e.target.value)} />}</Field>}
      </div>}
    </LoadState>
    {publishing && data && <Confirm open onOpenChange={setPublishing} onConfirm={publish} confirmLabel={t("Publish")}
      title={t("Publish revision {n}?", { n: num(data.revision) })}
      description={t("Published versions cannot be edited. Students only see it once it is assigned to them.")}>
      {data.warnings.length > 0 && <Toggle checked={acknowledge} onChange={setAcknowledge} label={t("I reviewed the warnings")} description={t("{n} warnings will be published with this version.", { n: num(data.warnings.length) })} />}
    </Confirm>}
  </Modal>;
}

function ReleaseViewer({ majorId, version, majorName, onClose }: { majorId: string; version: number; majorName: (id: string) => string; onClose: () => void }) {
  const { t, date } = useAdmin();
  const { data, error, loading, reload } = useResource(() => adminApi.release(majorId, version), [majorId, version]);
  return <Modal open onOpenChange={open => !open && onClose()} wide title={`${majorName(majorId)} · v${version}`} description={data ? `${data.label} · ${date(data.published_at, true)}` : undefined}
    footer={<Button variant="outline" onClick={onClose}>{t("Close")}</Button>}>
    <LoadState error={error} loading={loading && !data} onRetry={reload}>{data && <CurriculumOutline curriculum={data.curriculum} />}</LoadState>
  </Modal>;
}
