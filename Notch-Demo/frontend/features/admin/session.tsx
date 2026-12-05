"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ShellCopyContext } from "@/components/layout/shell-copy";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/services/api-client";
import type { Bilingual, Me } from "@/services/api-types";
import { homeFor } from "@/services/live-views";
import { adminApi } from "./api";
import { translate, type AdminLanguage } from "./i18n";

const LANGUAGE_KEY = "notch-admin-language";

export type Capability =
  | "admin.users.view" | "admin.users.create" | "admin.users.update" | "admin.users.deactivate"
  | "admin.courses.manage" | "admin.enrollments.manage" | "admin.advisors.assign" | "admin.curriculum.manage"
  | "admin.reports.view" | "admin.audit.view" | "admin.settings.manage" | "admin.permissions.manage";

type AdminContextValue = {
  me: Me;
  language: AdminLanguage;
  setLanguage: (language: AdminLanguage) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  pick: (value: Bilingual | null | undefined) => string;
  num: (value: number) => string;
  date: (value: string | null | undefined, withTime?: boolean) => string;
  can: (capability: Capability) => boolean;
  institution: Bilingual | null;
};

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin must be used inside the Admin Portal layout.");
  return value;
}

/** Live only: loads /me, admits administrators (backend-granted capabilities), and owns language and direction. */
export function AdminSession({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  const [language, setLanguageState] = useState<AdminLanguage>("en");
  const [institution, setInstitution] = useState<Bilingual | null>(null);

  useEffect(() => {
    let active = true;
    api.me().then(async account => {
      if (!active) return;
      setMe(account);
      let stored: string | null = null;
      try { stored = localStorage.getItem(LANGUAGE_KEY); } catch { /* storage unavailable */ }
      let next: AdminLanguage | null = stored === "ar" || stored === "en" ? stored : account.preferences?.ui_language ?? null;
      if (account.admin) {
        const settings = await adminApi.publicSettings().catch(() => null);
        if (!active) return;
        if (settings?.name_en || settings?.name_ar) setInstitution({ en: settings.name_en || settings.name_ar, ar: settings.name_ar || settings.name_en });
        next = next ?? settings?.default_language ?? "en";
      }
      setLanguageState(next ?? "en");
    }).catch(error => {
      if (!active) return;
      if (error instanceof ApiError && error.status === 401) router.replace("/login");
      else setFailed(true);
    });
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    const html = document.documentElement;
    const previous = { lang: html.lang, dir: html.dir };
    html.lang = language;
    html.dir = language === "ar" ? "rtl" : "ltr";
    return () => { html.lang = previous.lang; html.dir = previous.dir; };
  }, [language]);

  const setLanguage = useCallback((next: AdminLanguage) => {
    setLanguageState(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* the choice lasts for this visit */ }
  }, []);

  const value = useMemo<AdminContextValue | null>(() => {
    if (!me) return null;
    const locale = language === "ar" ? "ar-EG" : "en-GB";
    const held = new Set(me.admin?.capabilities ?? []);
    return {
      me, language, setLanguage, institution,
      t: (key, vars) => translate(language, key, vars),
      pick: value => value ? (language === "ar" ? value.ar || value.en : value.en || value.ar) : "",
      num: n => new Intl.NumberFormat(locale).format(n),
      date: (value, withTime = false) => value ? new Intl.DateTimeFormat(locale, withTime
        ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(new Date(value)) : "",
      can: capability => held.has(capability),
    };
  }, [me, language, setLanguage, institution]);

  const t = (key: string) => translate(language, key);
  if (failed) return <main className="mx-auto max-w-xl p-8"><p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-danger-ink">{t("Your account could not be loaded. Check the connection and reload.")} <Link className="underline" href="/login">{t("Sign in")}</Link></p></main>;
  if (!value) return <div className="min-h-dvh bg-background p-8"><p role="status" className="sr-only">{t("Loading your account…")}</p><div className="h-12 w-48 animate-pulse rounded-xl bg-muted" /></div>;
  if (!me?.admin) return <NotAdmin me={me!} t={t} />;
  return <AdminContext.Provider value={value}>
    <ShellCopyContext.Provider value={{ text: t, name: (_id, fallback) => fallback, direction: language === "ar" ? "rtl" : "ltr" }}>
      <AppShell role="admin" studentWorkspace>{children}</AppShell>
    </ShellCopyContext.Provider>
  </AdminContext.Provider>;
}

function NotAdmin({ me, t }: { me: Me; t: (key: string) => string }) {
  return <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 p-8 text-center">
    <span className="grid size-12 place-items-center rounded-full bg-warning-soft text-warning-ink"><ShieldAlert className="size-6" aria-hidden="true" /></span>
    <h1 className="text-xl font-semibold">{t("The Admin Portal is for administrator accounts.")}</h1>
    <p role="alert" className="text-sm text-muted-foreground">{t("Your account does not have administrator access. Ask a Super Admin to grant it.")}</p>
    <Button asChild><Link href={homeFor(me.role)}>{t("Go to your workspace")}</Link></Button>
  </main>;
}
