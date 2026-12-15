"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, ChevronDown, Focus, Globe, Moon, Sun, UserRoundCog } from "lucide-react";
import { BrandWordmark } from "@/components/layout/brand";
import { selectAppearance, useAppearance } from "@/components/layout/appearance";
import { PortalAccountMenu } from "@/features/auth/account-menu";
import { useStudentPortal } from "../store";
import styles from "./learning-page.module.css";

/**
 * The lecture workspace header: the only header on a lecture page (the global top bar is hidden there).
 * `standalone` adds what the global top bar would otherwise show: the logo, theme, language and account.
 */
export function WorkspaceHeader({ t, language, standalone, courseHref, courseCode, title, focus, onFocus, personalizeOpen, onPersonalize, personalize }: {
  t: (en: string, ar: string) => string; language: "en" | "ar"; standalone: boolean;
  courseHref: string; courseCode: string; title: string;
  focus: boolean; onFocus: (on: boolean) => void;
  personalizeOpen: boolean; onPersonalize: (open: boolean) => void; personalize: ReactNode;
}) {
  const appearance = useAppearance();
  return <header className={styles.workspaceHeader} data-standalone={standalone || undefined}>
    {standalone && <Link href="/student" className={styles.brandLink} aria-label={t("Notch home", "الصفحة الرئيسية لنوتش")}><BrandWordmark className="w-[88px]" /></Link>}
    <Link href={courseHref} className={styles.backLink}><ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" /><span>{t("Back to Course", "العودة إلى المقرر")}</span></Link>
    <span className={styles.headerDivider} aria-hidden="true" />
    <p className={styles.crumb}><bdi>{courseCode}</bdi><span aria-hidden="true"> / </span><span className="sr-only">: </span><bdi>{title}</bdi></p>
    <div className={styles.headerTools}>
      <button type="button" className={`${styles.focusPill} ${styles.desktopOnly}`} data-on={focus || undefined} aria-keyshortcuts={focus ? "Escape" : undefined}
        onClick={() => onFocus(!focus)} data-testid="focus-mode"><Focus aria-hidden="true" /><span>{focus ? t("Exit Focus", "إنهاء التركيز") : t("Focus Mode", "وضع التركيز")}</span></button>
      {standalone && <div className={styles.themeSwitch} role="group" aria-label={t("Theme", "المظهر")}>
        <button type="button" aria-pressed={appearance === "light"} aria-label={t("Light theme", "المظهر الفاتح")} title={t("Light theme", "المظهر الفاتح")} onClick={() => selectAppearance("light")}><Sun aria-hidden="true" /></button>
        <button type="button" aria-pressed={appearance === "dark"} aria-label={t("Dark theme", "المظهر الداكن")} title={t("Dark theme", "المظهر الداكن")} onClick={() => selectAppearance("dark")}><Moon aria-hidden="true" /></button>
      </div>}
      <span className={styles.headerDivider} aria-hidden="true" />
      <div className={styles.personalize}>
        <button type="button" className={styles.headerPill} aria-expanded={personalizeOpen} aria-haspopup="dialog" onClick={() => onPersonalize(!personalizeOpen)}>
          <UserRoundCog aria-hidden="true" /><span className={styles.pillText}>{t("Personalize", "تخصيص")}</span><ChevronDown aria-hidden="true" className={styles.pillChevron} />
        </button>
        {personalizeOpen && personalize}
      </div>
      {standalone && <>
        <span className={styles.headerDivider} aria-hidden="true" />
        <button type="button" className={styles.languageButton} aria-label={language === "en" ? "Switch to Arabic" : "Switch to English"}
          onClick={() => useStudentPortal.getState().setLanguage(language === "en" ? "ar" : "en")}>
          <Globe aria-hidden="true" /><span lang={language === "en" ? "ar" : "en"}>{language === "en" ? "العربية" : "English"}</span>
        </button>
        <PortalAccountMenu compact />
      </>}
    </div>
  </header>;
}
