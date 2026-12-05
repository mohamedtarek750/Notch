"use client";
import { useMemo, useState } from "react";
import { History } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { adminApi, type AuditEntry } from "./api";
import { ACTIONS, ENTITIES } from "./i18n";
import { useAdmin } from "./session";
import { DataTable, FilterSelect, Muted, Pagination, Toolbar, useDebounced, useErrorText, useResource, type Column } from "./ui";

/** The append-only audit log. Read-only: entries are never edited or deleted. */
export function ActivityPage() {
  const { t, pick, date, language } = useAdmin();
  const [filters, setFilters] = useState({ action: "", entity: "", from: "", to: "" });
  const [actor, setActor] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const actorQuery = useDebounced(actor);
  const query = useMemo(() => ({ ...filters, actor: actorQuery, page, page_size: pageSize }), [filters, actorQuery, page, pageSize]);
  const { data, error, loading, reload } = useResource(() => adminApi.activity(query), [query]);
  const errorText = useErrorText();
  const lang = language === "ar" ? 1 : 0;
  const set = (key: keyof typeof filters) => (value: string) => { setFilters(f => ({ ...f, [key]: value })); setPage(1); };
  const active = Object.values(filters).some(Boolean) || !!actor;

  const columns: Column<AuditEntry>[] = [
    { key: "when", header: t("When"), cell: e => <time dateTime={e.occurred_at} className="whitespace-nowrap">{date(e.occurred_at, true)}</time> },
    { key: "action", header: t("Action"), primary: true, cell: e => <span className="font-medium">{ACTIONS[e.action]?.[lang] ?? e.action}</span> },
    { key: "actor", header: t("Performed by"), cell: e => e.actor ? <span>{pick(e.actor.name)} <span dir="ltr" className="block text-xs text-muted-foreground">{e.actor.email}</span></span> : <Muted>{t("System")}</Muted> },
    { key: "entity", header: t("Affected record"), cell: e => <span>{ENTITIES[e.entity]?.[lang] ?? e.entity} <span dir="ltr" className="block truncate font-mono text-xs text-muted-foreground">{e.entity_id}</span></span> },
  ];

  return <>
    <PageHeader eyebrow={<><History className="size-3.5" aria-hidden="true" />{t("System Management")}</>} title={t("Activity Logs")}
      description={t("Every administrative change, from the append-only audit log. Passwords and secrets are never recorded.")} />
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={t("Activity Logs")}>
      <Toolbar search={actor} onSearch={value => { setActor(value); setPage(1); }} placeholder={t("Search by administrator email…")}
        actions={active && <Button size="sm" variant="ghost" onClick={() => { setFilters({ action: "", entity: "", from: "", to: "" }); setActor(""); setPage(1); }}>{t("Clear filters")}</Button>}>
        <FilterSelect label={t("Action")} value={filters.action} onChange={set("action")} options={(data?.actions ?? []).map(a => ({ value: a, label: ACTIONS[a]?.[lang] ?? a }))} />
        <FilterSelect label={t("Record type")} value={filters.entity} onChange={set("entity")} options={(data?.entities ?? []).map(e => ({ value: e, label: ENTITIES[e]?.[lang] ?? e }))} />
        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">{t("From")}
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={e => set("from")(e.target.value)} className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground" /></label>
        <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">{t("To")}
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={e => set("to")(e.target.value)} className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground" /></label>
      </Toolbar>
      {error ? <p role="alert" className="m-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{errorText(error).message} <button className="underline" onClick={reload}>{t("Retry")}</button></p>
        : <DataTable caption={t("Activity Logs")} columns={columns} rows={data?.items ?? []} rowKey={e => e.id} loading={loading && !data} empty={t("No activity matches these filters.")} />}
      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} />}
    </section>
  </>;
}
