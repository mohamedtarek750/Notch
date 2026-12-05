"use client";
import { Languages, ShieldCheck } from "lucide-react";
import { AccountMenu } from "@/features/auth/account-menu";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api-client";
import { CurrentTermBadge } from "@/components/layout/academic-term";
import { useAdmin } from "./session";

/** Language switch and the administrator's account menu (name, institution, sign out). */
export function AdminTopbarControls() {
  const { me, language, setLanguage, t, pick, institution } = useAdmin();
  return <>
    <CurrentTermBadge language={language} />
    <Button size="sm" variant="ghost" onClick={() => setLanguage(language === "en" ? "ar" : "en")} aria-label={language === "en" ? t("Switch to Arabic") : t("Switch to English")}>
      <Languages aria-hidden="true" /><span lang={language === "en" ? "ar" : "en"}>{language === "en" ? "العربية" : "English"}</span>
    </Button>
    <AccountMenu name={pick(me.name) || t("Administrator")} language={language} signOut={async () => { await api.logout(); window.location.replace("/login"); }}>
      <div className="flex items-center gap-2 px-3 pb-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
        <span className="truncate">{me.admin?.is_superuser ? "Superuser" : t("Administrator")}{institution ? ` · ${pick(institution)}` : ""}</span>
      </div>
    </AccountMenu>
  </>;
}
