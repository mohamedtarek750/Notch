"use client";
import { useState } from "react";
import { Check, KeyRound, Pencil, Plus, Power, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminApi, type Administrator, type AdministratorsData } from "./api";
import { useAdmin } from "./session";
import { Confirm, DataTable, Field, LoadState, Modal, Muted, Panel, SecretReveal, StatusBadge, TextInput, toast, useErrorText, useResource, type Column } from "./ui";

const GROUP_LABEL: Record<string, string> = { "Super Admin": "Super Admin", "Academic Admin": "Academic Admin", "User Management Admin": "User Management Admin" };

/** Administrator accounts and the permission groups they hold. Only groups you hold can be granted. */
export function PermissionsPage() {
  const { t, pick, date, me } = useAdmin();
  const self = (a: Administrator) => a.account_id === me.id;
  const { data, error, loading, reload } = useResource(() => adminApi.administrators(), []);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Administrator | null>(null);
  const [toggling, setToggling] = useState<Administrator | null>(null);
  const errorText = useErrorText();

  async function toggle() {
    if (!toggling) return;
    try { await adminApi.setAdministratorActive(toggling.account_id, !toggling.is_active); toast.success(t("Changes saved.")); reload(); }
    catch (e) { toast.error(errorText(e).message); throw e; }
  }

  const columns: Column<Administrator>[] = [
    { key: "name", header: t("Name"), primary: true, cell: a => <span className="flex flex-wrap items-center gap-2 font-medium">{pick(a.name)}{self(a) && <Badge tone="neutral">{t("You")}</Badge>}</span> },
    { key: "email", header: t("Email"), cell: a => <span dir="ltr">{a.email}</span> },
    { key: "groups", header: t("Groups"), cell: a => a.is_superuser ? <Badge tone="brand">{t("Superuser")}</Badge>
      : a.groups.length ? <span className="flex flex-wrap gap-1">{a.groups.map(g => <Badge key={g} tone="brand">{t(GROUP_LABEL[g] ?? g)}</Badge>)}</span> : <Muted>{t("No groups")}</Muted> },
    { key: "last_login", header: t("Last login"), hideOnMobile: true, cell: a => a.last_login ? date(a.last_login, true) : <Muted>{t("Never")}</Muted> },
    { key: "status", header: t("Account status"), cell: a => <StatusBadge status={a.is_active ? "active" : "inactive"} /> },
    { key: "actions", header: t("Actions"), cell: a => a.is_superuser || self(a) ? <Muted>—</Muted> : <div className="flex gap-1">
      <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label={`${t("Edit groups")} ${pick(a.name)}`}><Pencil aria-hidden="true" /></Button>
      <Button size="sm" variant="ghost" onClick={() => setToggling(a)} aria-label={`${a.is_active ? t("Deactivate") : t("Activate")} ${pick(a.name)}`}><Power aria-hidden="true" /></Button>
    </div> },
  ];

  return <>
    <PageHeader eyebrow={<><ShieldCheck className="size-3.5" aria-hidden="true" />{t("System Management")}</>} title={t("Roles & Permissions")}
      description={t("Administrator accounts and their permission groups. Every action is checked again by the backend.")}
      actions={<Button onClick={() => setCreating(true)}><Plus aria-hidden="true" />{t("Add administrator")}</Button>} />
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && <div className="space-y-6">
        <section className="rounded-xl border border-border bg-card shadow-card">
          <DataTable caption={t("Administrators")} columns={columns} rows={data.administrators} rowKey={a => a.account_id} empty={t("No administrators.")} />
        </section>
        <Panel title={t("Permission groups")} description={t("What each group may do.")}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">{t("Permission groups")}</caption>
              <thead><tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-2 text-start font-semibold">{t("Permission")}</th>
                {data.groups.map(g => <th key={g.name} scope="col" className="px-2 py-2 text-center font-semibold">{t(GROUP_LABEL[g.name] ?? g.name)}</th>)}
              </tr></thead>
              <tbody>{data.capabilities.map(c => <tr key={c.id} className="border-b border-border last:border-0">
                <th scope="row" className="py-2 text-start font-normal">{t(c.label)}</th>
                {data.groups.map(g => <td key={g.name} className="px-2 py-2 text-center">
                  {g.capabilities.includes(c.id) ? <Check className="mx-auto size-4 text-success-ink" aria-label={t("Yes")} /> : <span className="text-muted-foreground" aria-label={t("No")}>—</span>}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </Panel>
      </div>}
    </LoadState>
    {creating && data && <AdministratorForm catalog={data} onClose={() => setCreating(false)} onSaved={reload} />}
    {editing && data && <AdministratorForm catalog={data} administrator={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    {toggling && <Confirm open onOpenChange={open => !open && setToggling(null)} onConfirm={toggle} destructive={toggling.is_active}
      confirmLabel={toggling.is_active ? t("Deactivate") : t("Activate")}
      title={toggling.is_active ? t("Deactivate {name}?", { name: pick(toggling.name) }) : t("Activate {name}?", { name: pick(toggling.name) })}
      description={toggling.is_active ? t("They will be signed out and cannot sign in. Nothing is deleted.") : t("They can sign in again with their existing password.")} />}
  </>;
}

function AdministratorForm({ catalog, administrator, onClose, onSaved }: { catalog: AdministratorsData; administrator?: Administrator; onClose: () => void; onSaved: () => void }) {
  const { t, can, me } = useAdmin();
  const errorText = useErrorText();
  const [v, setV] = useState({ name_en: "", name_ar: "", email: "" });
  const [groups, setGroups] = useState<string[]>(administrator?.groups ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  // A group can be granted only when you hold every capability in it (the backend enforces the same rule).
  const grantable = (name: string) => me.admin?.is_superuser || (catalog.groups.find(g => g.name === name)?.capabilities ?? []).every(c => can(c as never));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!administrator) {
      if (!v.name_en.trim()) next.name_en = t("This field is required.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) next.email = t("Enter a valid email address.");
    }
    if (!groups.length) next.groups = t("Choose at least one group.");
    setErrors(next);
    if (Object.keys(next).length || busy) return;
    setBusy(true); setSummary(null);
    try {
      if (administrator) {
        await adminApi.setAdministratorGroups(administrator.account_id, groups);
        toast.success(t("Changes saved.")); onSaved(); onClose();
      } else {
        const result = await adminApi.createAdministrator({ name_en: v.name_en.trim(), name_ar: v.name_ar.trim(), email: v.email.trim(), groups });
        toast.success(t("Administrator created.")); onSaved();
        if (result.temporary_password) setSecret(result.temporary_password); else onClose();
      }
    } catch (e) { const text = errorText(e); setErrors(text.fields); setSummary(text.message); } finally { setBusy(false); }
  }

  if (secret) return <Modal open onOpenChange={open => !open && onClose()} title={t("Administrator created")}
    footer={<Button onClick={onClose}>{t("Done")}</Button>}>
    <div className="space-y-3 text-sm">
      <p className="flex items-center gap-2"><KeyRound className="size-4" aria-hidden="true" />{t("Share this temporary password securely. It is shown only once.")}</p>
      <SecretReveal secret={secret} />
    </div>
  </Modal>;

  return <Modal open onOpenChange={open => !open && !busy && onClose()} title={administrator ? t("Edit groups") : t("Add administrator")}
    footer={<><Button variant="outline" onClick={onClose} disabled={busy}>{t("Cancel")}</Button>
      <Button type="submit" form="administrator-form" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save")}</Button></>}>
    <form id="administrator-form" onSubmit={submit} noValidate className="space-y-4">
      {summary && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{summary}</p>}
      {!administrator && <>
        <Field label={t("Name (English)")} required error={errors.name_en}>{p => <TextInput {...p} value={v.name_en} onChange={e => setV(x => ({ ...x, name_en: e.target.value }))} />}</Field>
        <Field label={t("Name (Arabic)")} error={errors.name_ar}>{p => <TextInput {...p} dir="rtl" lang="ar" value={v.name_ar} onChange={e => setV(x => ({ ...x, name_ar: e.target.value }))} />}</Field>
        <Field label={t("Email")} required error={errors.email}>{p => <TextInput {...p} type="email" dir="ltr" autoComplete="off" value={v.email} onChange={e => setV(x => ({ ...x, email: e.target.value }))} />}</Field>
      </>}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">{t("Groups")}</legend>
        {errors.groups && <p className="text-xs font-medium text-danger-ink">{errors.groups}</p>}
        {catalog.groups.map(g => {
          const allowed = grantable(g.name);
          return <label key={g.name} className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:disabled]:opacity-60">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--notch-primary)]" checked={groups.includes(g.name)} disabled={!allowed}
              onChange={e => setGroups(list => e.target.checked ? [...list, g.name] : list.filter(x => x !== g.name))} />
            <span><span className="font-medium">{t(GROUP_LABEL[g.name] ?? g.name)}</span>
              <span className="block text-xs text-muted-foreground">{g.capabilities.map(c => t(catalog.capabilities.find(x => x.id === c)?.label ?? c)).join(" · ")}</span>
              {!allowed && <span className="block text-xs text-warning-ink">{t("You can only grant groups whose permissions you hold.")}</span>}</span>
          </label>;
        })}
      </fieldset>
    </form>
  </Modal>;
}
