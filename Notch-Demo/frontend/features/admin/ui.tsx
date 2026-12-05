"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog, Tabs as TabsPrimitive } from "radix-ui";
import { create } from "zustand";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, Search, X, XCircle, type LucideIcon } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import type { PersonStatus } from "./api";
import { AR } from "./i18n";
import { useAdmin } from "./session";

/* ------------------------------------------------------------------ data loading */

export function useResource<T>(load: () => Promise<T>, deps: unknown[]) {
  const [version, setVersion] = useState(0);
  // A request is identified by its inputs; loading means the latest settled result is for older inputs.
  const key = JSON.stringify([...deps, version]);
  const [state, setState] = useState<{ data: T | null; error: unknown; key: string | null }>({ data: null, error: null, key: null });
  const loader = useRef(load);
  useEffect(() => { loader.current = load; });
  useEffect(() => {
    let active = true;
    loader.current().then(result => { if (active) setState({ data: result, error: null, key }); })
      .catch(e => { if (active) setState(s => ({ data: s.data, error: e, key })); });
    return () => { active = false; };
  }, [key]);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const setData = useCallback((data: T | null) => setState(s => ({ ...s, data })), []);
  return { data: state.data, error: state.key === key ? state.error : null, loading: state.key !== key, reload, setData };
}

/** Debounced value for search boxes, so each keystroke does not hit the API. */
export function useDebounced<T>(value: T, delay = 300) {
  const [current, setCurrent] = useState(value);
  useEffect(() => { const id = setTimeout(() => setCurrent(value), delay); return () => clearTimeout(id); }, [value, delay]);
  return current;
}

const FIELD_MESSAGES: Record<string, string> = {
  required: "This field is required.", invalid: "This value is not valid.", unknown: "Unknown value.", too_long: "Too long.",
  duplicate: "This record already exists.", weak: "The password does not meet the password rules.", cycle: "These prerequisites would create a cycle.",
};

/** Localized summary and per-field messages for any API failure. */
export function useErrorText() {
  const { t } = useAdmin();
  return useCallback((error: unknown): { message: string; fields: Record<string, string> } => {
    if (error instanceof ApiError) {
      const fields: Record<string, string> = {};
      for (const [field, codes] of Object.entries(error.details ?? {})) {
        const code = Array.isArray(codes) ? String(codes[0]) : "";
        if (field === "email" && code === "invalid") fields[field] = t("Enter a valid email address.");
        else if (field === "institution_id" && code === "invalid") fields[field] = t("Use letters, numbers, dots, dashes or underscores.");
        else if (FIELD_MESSAGES[code]) fields[field] = t(FIELD_MESSAGES[code]);
      }
      if (error.status === 401) return { message: t("Your session has expired. Sign in again."), fields };
      if (error.status === 403) return { message: t(error.message) || t("Your administrator account does not have this permission."), fields };
      if (error.status === 404) return { message: t("Not found. It may have been removed or you may not have access."), fields };
      if (error.status === 409 || error.status === 400) {
        // Known backend messages are translated; a generic one with field errors points at the fields.
        const known = error.message in AR;
        return { message: !known && Object.keys(fields).length ? t("Check the highlighted fields.") : t(error.message), fields };
      }
      return { message: t("The request could not be completed."), fields };
    }
    return { message: t("Could not reach the Notch backend. Check the connection and retry."), fields: {} };
  }, [t]);
}

/* ------------------------------------------------------------------ toasts */

type Toast = { id: number; tone: "success" | "error"; text: string };
const useToasts = create<{ items: Toast[]; push: (tone: Toast["tone"], text: string) => void; dismiss: (id: number) => void }>(set => ({
  items: [],
  push: (tone, text) => {
    const id = Date.now() + Math.random();
    set(s => ({ items: [...s.items, { id, tone, text }] }));
    setTimeout(() => set(s => ({ items: s.items.filter(item => item.id !== id) })), 5000);
  },
  dismiss: id => set(s => ({ items: s.items.filter(item => item.id !== id) })),
}));
export const toast = {
  success: (text: string) => useToasts.getState().push("success", text),
  error: (text: string) => useToasts.getState().push("error", text),
};

export function Toaster() {
  const items = useToasts(s => s.items);
  const dismiss = useToasts(s => s.dismiss);
  const { t } = useAdmin();
  return <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4 sm:items-end sm:pe-6">
    {items.map(item => <div key={item.id} role={item.tone === "error" ? "alert" : "status"}
      className={cn("pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-popover p-3.5 text-sm text-popover-foreground shadow-raised animate-dialog-in",
        item.tone === "error" ? "border-danger/40" : "border-success/40")}>
      {item.tone === "error" ? <XCircle className="mt-0.5 size-4 shrink-0 text-danger-ink" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-ink" aria-hidden="true" />}
      <p className="min-w-0 flex-1 leading-5">{item.text}</p>
      <button type="button" onClick={() => dismiss(item.id)} className="rounded-md p-0.5 text-muted-foreground hover:text-foreground" aria-label={t("Close")}><X className="size-4" aria-hidden="true" /></button>
    </div>)}
  </div>;
}

/* ------------------------------------------------------------------ layout pieces */

export function Panel({ title, description, actions, children, className, bodyClassName }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  const id = useId();
  return <Card as="section" aria-labelledby={title ? id : undefined} className={cn("min-w-0", className)}>
    {(title || actions) && <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div className="min-w-0">
        {title && <h2 id={id} className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>}
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>}
    <div className={cn("p-5", bodyClassName)}>{children}</div>
  </Card>;
}

export function Kpi({ label, value, icon: Icon, tone = "neutral", hint, href }: { label: string; value: React.ReactNode; icon: LucideIcon; tone?: "neutral" | "brand" | "warning" | "danger" | "success"; hint?: React.ReactNode; href?: string }) {
  const tones = { neutral: "bg-muted text-muted-foreground", brand: "bg-secondary text-brand-2", warning: "bg-warning-soft text-warning-ink", danger: "bg-danger-soft text-danger-ink", success: "bg-success-soft text-success-ink" };
  const body = <>
    <div className="flex items-start justify-between gap-3">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tones[tone])}><Icon className="size-[18px]" aria-hidden="true" /></span>
    </div>
    <p className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-foreground">{value}</p>
    {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
  </>;
  return href
    ? <a href={href} className="block rounded-xl border border-border bg-card p-4 shadow-card outline-none transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">{body}</a>
    : <div className="rounded-xl border border-border bg-card p-4 shadow-card">{body}</div>;
}

export function StatusBadge({ status }: { status: PersonStatus | "archived" | "active" }) {
  const { t } = useAdmin();
  if (status === "active") return <Badge tone="success">{t("Active")}</Badge>;
  if (status === "archived") return <Badge tone="neutral">{t("Archived")}</Badge>;
  if (status === "no_account") return <Badge tone="warning">{t("No login")}</Badge>;
  return <Badge tone="danger">{t("Inactive")}</Badge>;
}

export function Tabs({ value, onChange, tabs, children }: { value: string; onChange: (value: string) => void; tabs: { value: string; label: string; count?: number }[]; children: React.ReactNode }) {
  const { language } = useAdmin();
  return <TabsPrimitive.Root value={value} onValueChange={onChange} dir={language === "ar" ? "rtl" : "ltr"}>
    <TabsPrimitive.List className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map(tab => <TabsPrimitive.Trigger key={tab.value} value={tab.value}
        className="relative -mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-primary data-[state=active]:text-foreground">
        {tab.label}{tab.count !== undefined && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums">{tab.count}</span>}
      </TabsPrimitive.Trigger>)}
    </TabsPrimitive.List>
    {children}
  </TabsPrimitive.Root>;
}
export const TabPanel = TabsPrimitive.Content;

export function LoadState({ error, loading, onRetry, children, skeleton }: { error: unknown; loading: boolean; onRetry: () => void; children: React.ReactNode; skeleton?: React.ReactNode }) {
  const { t } = useAdmin();
  const errorText = useErrorText();
  if (error) return <ErrorState title={t("Something went wrong")} description={errorText(error).message} action={<Button size="sm" variant="outline" onClick={onRetry}>{t("Retry")}</Button>} />;
  if (loading) return <div role="status" aria-label={t("Loading")}>{skeleton ?? <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>}</div>;
  return <>{children}</>;
}

/* ------------------------------------------------------------------ tables */

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  sortKey?: string;
  className?: string;
  /** Shown as the card title on small screens. */
  primary?: boolean;
  hideOnMobile?: boolean;
};

export function DataTable<T>({ columns, rows, rowKey, loading, empty, sort, onSort, selected, onSelect, caption }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; loading?: boolean; empty: string;
  sort?: { key: string; dir: "asc" | "desc" }; onSort?: (key: string) => void;
  selected?: Set<string>; onSelect?: (keys: Set<string>) => void; caption: string;
}) {
  const { t } = useAdmin();
  const allKeys = rows.map(rowKey);
  const allSelected = !!selected && allKeys.length > 0 && allKeys.every(k => selected.has(k));
  const toggle = (key: string) => {
    if (!selected || !onSelect) return;
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    onSelect(next);
  };
  if (loading) return <div role="status" aria-label={t("Loading")} className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>;
  if (!rows.length) return <div className="p-4"><EmptyState title={empty} /></div>;
  const primary = columns.find(c => c.primary) ?? columns[0];
  return <>
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border bg-muted/40 text-start text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            {onSelect && <th scope="col" className="w-10 px-4 py-3 text-start">
              <input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={allSelected} aria-label={t("Selected")}
                onChange={() => onSelect(allSelected ? new Set() : new Set(allKeys))} />
            </th>}
            {columns.map(column => <th key={column.key} scope="col" className={cn("px-4 py-3 text-start font-semibold", column.className)}
              aria-sort={sort && column.sortKey && sort.key === column.sortKey ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
              {column.sortKey && onSort ? <button type="button" onClick={() => onSort(column.sortKey!)} className="inline-flex items-center gap-1 rounded uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                {column.header}
                {sort?.key === column.sortKey ? (sort.dir === "asc" ? <ArrowUp className="size-3.5" aria-hidden="true" /> : <ArrowDown className="size-3.5" aria-hidden="true" />) : <ArrowUpDown className="size-3.5 opacity-50" aria-hidden="true" />}
              </button> : column.header}
            </th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const key = rowKey(row);
            return <tr key={key} className={cn("border-b border-border last:border-0 transition-colors hover:bg-muted/40", selected?.has(key) && "bg-secondary/50")}>
              {onSelect && <td className="px-4 py-3"><input type="checkbox" className="size-4 accent-[var(--notch-primary)]" checked={selected?.has(key) ?? false} onChange={() => toggle(key)} aria-label={t("Selected")} /></td>}
              {columns.map(column => <td key={column.key} className={cn("px-4 py-3 align-middle", column.className)}>{column.cell(row)}</td>)}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <ul className="divide-y divide-border md:hidden" aria-label={caption}>
      {rows.map(row => {
        const key = rowKey(row);
        return <li key={key} className="flex gap-3 p-4">
          {onSelect && <input type="checkbox" className="mt-1 size-4 accent-[var(--notch-primary)]" checked={selected?.has(key) ?? false} onChange={() => toggle(key)} aria-label={t("Selected")} />}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="font-medium">{primary.cell(row)}</div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
              {columns.filter(c => c !== primary && !c.hideOnMobile).map(column => <div key={column.key} className="min-w-0">
                <dt className="text-muted-foreground">{column.header}</dt>
                <dd className="mt-0.5 min-w-0 break-words text-sm text-foreground">{column.cell(row)}</dd>
              </div>)}
            </dl>
          </div>
        </li>;
      })}
    </ul>
  </>;
}

export function Pagination({ page, pageSize, total, onPage, onPageSize }: { page: number; pageSize: number; total: number; onPage: (page: number) => void; onPageSize?: (size: number) => void }) {
  const { t, num } = useAdmin();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground">
    <p className="tabular-nums">{num(from)}–{num(to)} {t("of")} {num(total)}</p>
    <div className="flex items-center gap-2">
      {onPageSize && <label className="flex items-center gap-2"><span className="hidden sm:inline">{t("Rows per page")}</span>
        <select value={pageSize} onChange={e => onPageSize(Number(e.target.value))} className="min-h-9 rounded-lg border border-input bg-card px-2 text-foreground">
          {[10, 25, 50, 100].map(n => <option key={n} value={n}>{num(n)}</option>)}
        </select></label>}
      <Button variant="outline" size="icon-sm" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label={t("Previous")}><ChevronLeft className="rtl:-scale-x-100" aria-hidden="true" /></Button>
      <span className="min-w-12 text-center tabular-nums">{num(page)} / {num(pages)}</span>
      <Button variant="outline" size="icon-sm" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label={t("Next")}><ChevronRight className="rtl:-scale-x-100" aria-hidden="true" /></Button>
    </div>
  </div>;
}

/** Search, sort and paging state for a server-side list. */
export function useListState(initial: Record<string, string> = {}, defaultSort = "name") {
  const [filters, setFilters] = useState<Record<string, string>>(initial);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: defaultSort, dir: "asc" });
  const q = useDebounced(search);
  const setFilter = (key: string, value: string) => { setFilters(f => ({ ...f, [key]: value })); setPage(1); };
  const toggleSort = (key: string) => setSort(s => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
  const clear = () => { setFilters(initial); setSearch(""); setPage(1); };
  const active = Object.values(filters).some(Boolean) || !!search;
  const query = useMemo(() => ({ ...filters, q, page, page_size: pageSize, sort: sort.key, dir: sort.dir }), [filters, q, page, pageSize, sort]);
  return { filters, setFilter, search, setSearch: (value: string) => { setSearch(value); setPage(1); }, page, setPage, pageSize, setPageSize: (n: number) => { setPageSize(n); setPage(1); }, sort, toggleSort, clear, active, query };
}

export function Toolbar({ search, onSearch, placeholder, children, actions }: { search?: string; onSearch?: (value: string) => void; placeholder?: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  const { t } = useAdmin();
  return <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
    {onSearch && <label className="relative min-w-0 lg:w-72">
      <span className="sr-only">{t("Search")}</span>
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input type="search" value={search} onChange={e => onSearch(e.target.value)} placeholder={placeholder ?? t("Search…")}
        className="min-h-10 w-full rounded-lg border border-input bg-background ps-9 pe-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring" />
    </label>}
    {children && <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>}
    {actions && <div className="flex flex-wrap items-center gap-2 lg:ms-auto">{actions}</div>}
  </div>;
}

export function FilterSelect({ label, value, onChange, options, allLabel }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; allLabel?: string }) {
  const { t } = useAdmin();
  return <label className="flex min-w-0 items-center">
    <span className="sr-only">{label}</span>
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={label}
      className={cn("min-h-10 max-w-[13rem] truncate rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", value ? "border-primary text-foreground" : "text-muted-foreground")}>
      <option value="">{label}: {allLabel ?? t("All")}</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

/* ------------------------------------------------------------------ dialogs and forms */

export function Modal({ open, onOpenChange, title, description, children, footer, wide }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const { language, t } = useAdmin();
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--notch-brand-ink)]/55 animate-fade-in" />
      <Dialog.Content dir={language === "ar" ? "rtl" : "ltr"}
        className={cn("fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-raised animate-dialog-in sm:inset-auto sm:start-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl rtl:sm:translate-x-1/2", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <Dialog.Title className="text-lg font-semibold tracking-tight">{title}</Dialog.Title>
            {description ? <Dialog.Description className="mt-1 text-sm leading-6 text-muted-foreground">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
          </div>
          <Dialog.Close asChild><Button variant="ghost" size="icon-sm" aria-label={t("Close")}><X aria-hidden="true" /></Button></Dialog.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">{footer}</div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function Confirm({ open, onOpenChange, title, description, confirmLabel, destructive, onConfirm, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; confirmLabel: string; destructive?: boolean; onConfirm: () => Promise<void>; children?: React.ReactNode }) {
  const { t, language } = useAdmin();
  const [busy, setBusy] = useState(false);
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  return <AlertDialog open={open} onOpenChange={next => { if (!busy) { onOpenChange(next); setError(null); } }}>
    <AlertDialogContent dir={language === "ar" ? "rtl" : "ltr"}>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription>{description}</AlertDialogDescription>
      {children}
      {error && <p role="alert" className="mt-3 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>{t("Cancel")}</AlertDialogCancel>
        <Button variant={destructive ? "destructive" : "default"} disabled={busy} aria-busy={busy} onClick={async () => {
          setBusy(true); setError(null);
          try { await onConfirm(); onOpenChange(false); } catch (e) { setError(errorText(e).message); } finally { setBusy(false); }
        }}>{busy ? t("Saving") + "…" : confirmLabel}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

const control = "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Field({ label, required, hint, error, children, className }: { label: string; required?: boolean; hint?: string; error?: string; children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string; required?: boolean }) => React.ReactNode; className?: string }) {
  const id = useId();
  const { t } = useAdmin();
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return <div className={cn("space-y-1.5", className)}>
    <label htmlFor={id} className="flex items-center gap-1 text-sm font-medium">
      {label}{required ? <span className="text-danger-ink" aria-hidden="true">*</span> : <span className="text-xs font-normal text-muted-foreground">({t("Optional")})</span>}
    </label>
    {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described, required })}
    {hint && !error && <p id={`${id}-hint`} className="text-xs leading-5 text-muted-foreground">{hint}</p>}
    {error && <p id={`${id}-error`} className="text-xs font-medium text-danger-ink">{error}</p>}
  </div>;
}

export function TextInput(props: React.ComponentProps<"input">) {
  return <input {...props} className={cn(control, props.className)} />;
}
export function TextArea(props: React.ComponentProps<"textarea">) {
  return <textarea {...props} className={cn(control, "min-h-24 py-2", props.className)} />;
}
export function SelectInput({ options, placeholder, ...props }: React.ComponentProps<"select"> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return <select {...props} className={cn(control, props.className)}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}
export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (value: boolean) => void; label: string; description?: string }) {
  const id = useId();
  return <div className="flex items-start gap-3">
    <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className={cn("relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", checked ? "bg-primary" : "bg-[var(--notch-disabled-bg)]")}>
      <span className={cn("inline-block size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px] rtl:-translate-x-[22px]" : "translate-x-0.5 rtl:-translate-x-0.5")} />
    </button>
    <label htmlFor={id} className="min-w-0 cursor-pointer">
      <span className="block text-sm font-medium">{label}</span>
      {description && <span className="block text-xs leading-5 text-muted-foreground">{description}</span>}
    </label>
  </div>;
}

/** Searchable checklist with chips; used to pick students, courses, instructors. */
export function MultiPicker({ options, value, onChange, placeholder, label, single, loading }: { options: { value: string; label: string; detail?: string }[]; value: string[]; onChange: (value: string[]) => void; placeholder?: string; label: string; single?: boolean; loading?: boolean }) {
  const { t, num } = useAdmin();
  const [query, setQuery] = useState("");
  const shown = options.filter(o => !query || `${o.label} ${o.detail ?? ""}`.toLowerCase().includes(query.toLowerCase())).slice(0, 200);
  const byValue = new Map(options.map(o => [o.value, o]));
  const toggle = (key: string) => onChange(single ? (value.includes(key) ? [] : [key]) : value.includes(key) ? value.filter(v => v !== key) : [...value, key]);
  return <div className="rounded-lg border border-input bg-background">
    {value.length > 0 && <div className="flex flex-wrap gap-1.5 border-b border-border p-2">
      {value.map(key => <span key={key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
        <span className="truncate">{byValue.get(key)?.label ?? key}</span>
        <button type="button" onClick={() => toggle(key)} aria-label={`${t("Remove")} ${byValue.get(key)?.label ?? key}`} className="rounded-full hover:text-foreground"><X className="size-3" aria-hidden="true" /></button>
      </span>)}
    </div>}
    <div className="relative border-b border-border">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={placeholder ?? t("Search…")} aria-label={label}
        className="min-h-10 w-full rounded-t-lg bg-transparent ps-9 pe-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </div>
    <ul role="listbox" aria-label={label} aria-multiselectable={!single} className="max-h-56 overflow-y-auto p-1">
      {loading && <li className="px-3 py-2 text-sm text-muted-foreground">{t("Loading…")}</li>}
      {!loading && !shown.length && <li className="px-3 py-2 text-sm text-muted-foreground">{t("No data yet.")}</li>}
      {shown.map(option => {
        const on = value.includes(option.value);
        return <li key={option.value} role="option" aria-selected={on}>
          <button type="button" onClick={() => toggle(option.value)} className={cn("flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", on && "bg-secondary/60")}>
            <span className={cn("grid size-4 shrink-0 place-items-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{on && <Check className="size-3" aria-hidden="true" />}</span>
            <span className="min-w-0 flex-1"><span className="block truncate">{option.label}</span>{option.detail && <span className="block truncate text-xs text-muted-foreground">{option.detail}</span>}</span>
          </button>
        </li>;
      })}
    </ul>
    {!single && <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">{t("{n} selected", { n: num(value.length) })}</p>}
  </div>;
}

/** A one-time secret (temporary password) with copy; never stored by the client. */
export function SecretReveal({ secret }: { secret: string }) {
  const { t } = useAdmin();
  const [copied, setCopied] = useState(false);
  return <div className="rounded-xl border border-warning/40 bg-warning-soft p-4">
    <p className="text-sm font-semibold text-warning-ink">{t("Temporary password")}</p>
    <div className="mt-2 flex items-center gap-2">
      <code dir="ltr" className="min-w-0 flex-1 select-all break-all rounded-lg bg-card px-3 py-2 font-mono text-sm">{secret}</code>
      <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(secret); setCopied(true); } catch { setCopied(false); } }}>
        <Copy aria-hidden="true" />{copied ? t("Copied") : t("Copy")}
      </Button>
    </div>
    <p className="mt-2 text-xs leading-5 text-warning-ink">{t("Shown once. Share it securely; it is not stored in readable form.")}</p>
  </div>;
}

export function Definition({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm text-foreground">{children}</dd></div>;
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}
