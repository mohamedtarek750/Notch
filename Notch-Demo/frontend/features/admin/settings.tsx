"use client";
import { useState } from "react";
import { Settings } from "lucide-react";
import { AppearanceControl } from "@/components/layout/appearance";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { adminApi, type InstitutionSettings } from "./api";
import { useAdmin } from "./session";
import { Definition, Field, LoadState, Muted, Panel, SelectInput, TextInput, Toggle, toast, useErrorText, useResource } from "./ui";

export function SettingsPage() {
  const { t, can } = useAdmin();
  return <>
    <PageHeader eyebrow={<><Settings className="size-3.5" aria-hidden="true" />{t("System Management")}</>} title={t("Settings")}
      description={t("Institution defaults, your account and how the portal looks. Infrastructure settings are not shown here.")} />
    <div className="grid gap-6 xl:grid-cols-2">
      {can("admin.users.view") || can("admin.settings.manage") ? <InstitutionPanel /> : null}
      <div className="space-y-6">
        <AppearancePanel />
        <PasswordPanel />
      </div>
    </div>
  </>;
}

function InstitutionPanel() {
  const { t, can } = useAdmin();
  const { data, error, loading, reload, setData } = useResource(() => adminApi.settings(), []);
  const editable = can("admin.settings.manage");
  return <Panel title={t("Institution")} description={editable ? t("Defaults used when creating courses and for new users.") : t("Only administrators with settings permission can change these.")}>
    <LoadState error={error} loading={loading && !data} onRetry={reload}>
      {data && <InstitutionForm key={data.updated_at ?? "initial"} data={data} editable={editable} onSaved={setData} />}
    </LoadState>
  </Panel>;
}

function InstitutionForm({ data, editable, onSaved }: { data: InstitutionSettings; editable: boolean; onSaved: (settings: InstitutionSettings) => void }) {
  const { t, pick } = useAdmin();
  const errorText = useErrorText();
  const [v, setV] = useState({ name_en: data.name_en, name_ar: data.name_ar, default_language: data.default_language, default_open_enrollment: data.default_open_enrollment });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setErrors({});
    try { onSaved(await adminApi.saveSettings(v)); toast.success(t("Changes saved.")); }
    catch (e) { const text = errorText(e); setErrors(text.fields); toast.error(text.message); } finally { setBusy(false); }
  }

  return <form onSubmit={save} className="space-y-4">
    <Field label={t("Institution name (English)")} error={errors.name_en}>{p => <TextInput {...p} value={v.name_en} disabled={!editable} onChange={e => setV({ ...v, name_en: e.target.value })} />}</Field>
    <Field label={t("Institution name (Arabic)")} error={errors.name_ar}>{p => <TextInput {...p} dir="rtl" lang="ar" value={v.name_ar} disabled={!editable} onChange={e => setV({ ...v, name_ar: e.target.value })} />}</Field>
    <Field label={t("Default language")} error={errors.default_language}>{p => <SelectInput {...p} value={v.default_language} disabled={!editable}
      onChange={e => setV({ ...v, default_language: e.target.value as "en" | "ar" })} options={[{ value: "en", label: "English" }, { value: "ar", label: "العربية" }]} />}</Field>
    <Toggle checked={v.default_open_enrollment} onChange={value => editable && setV({ ...v, default_open_enrollment: value })} label={t("Open enrollment by default")} description={t("New courses let students enroll themselves unless changed.")} />
    <dl><Definition label={t("Current term")}>{data.current_term ? pick(data.current_term.name) : <Muted>{t("Not set")}</Muted>}</Definition></dl>
    {editable && <div className="flex justify-end"><Button type="submit" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Save changes")}</Button></div>}
  </form>;
}

function AppearancePanel() {
  const { t, language, setLanguage } = useAdmin();
  return <Panel title={t("Language and appearance")} description={t("Saved in this browser for your account.")}>
    <div className="flex flex-wrap items-end gap-4">
      <Field label={t("Language")} className="min-w-48 flex-1">{p => <SelectInput {...p} value={language} onChange={e => setLanguage(e.target.value as "en" | "ar")} options={[{ value: "en", label: "English" }, { value: "ar", label: "العربية" }]} />}</Field>
      <div className="flex items-center gap-2 text-sm font-medium">{t("Theme")}<AppearanceControl /></div>
    </div>
  </Panel>;
}

function PasswordPanel() {
  const { t } = useAdmin();
  const errorText = useErrorText();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!current) found.current_password = t("This field is required.");
    if (next.length < 8) found.new_password = t("Use at least 8 characters.");
    if (next !== confirm) found.confirm = t("The passwords do not match.");
    setErrors(found);
    if (Object.keys(found).length || busy) return;
    setBusy(true);
    try {
      await adminApi.changeOwnPassword(current, next);
      setCurrent(""); setNext(""); setConfirm("");
      toast.success(t("Password changed."));
    } catch (e) { const text = errorText(e); setErrors(text.fields); toast.error(text.message); } finally { setBusy(false); }
  }

  return <Panel title={t("Change your password")}>
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label={t("Current password")} required error={errors.current_password}>{p => <TextInput {...p} type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />}</Field>
      <Field label={t("New password")} required error={errors.new_password} hint={t("Use at least 8 characters.")}>{p => <TextInput {...p} type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />}</Field>
      <Field label={t("Confirm new password")} required error={errors.confirm}>{p => <TextInput {...p} type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />}</Field>
      <div className="flex justify-end"><Button type="submit" disabled={busy} aria-busy={busy}>{busy ? t("Saving") + "…" : t("Change password")}</Button></div>
    </form>
  </Panel>;
}
