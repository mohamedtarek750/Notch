"use client";
import { withLiveCopy } from "@/lib/live-shell-copy";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  Link,
  usePathname,
  Globe2,
  Users,
  Bell,
  Send,
  Route,
  ShieldCheck,
  Activity,
  type ReactNode,
} from "@/features/advisor/runtime";
import { ShellCopyContext } from "@/components/layout/shell-copy";
import { shellArabic } from "../services/shell-language";
import { nameOf } from "../services/language";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { CurrentTermBadge } from "@/components/layout/academic-term";
import type { Language } from "../services/advisor";
import styles from "./advisor.module.css";
const Locale = createContext<{
  lang: Language;
  t: (en: string, ar: string) => string;
}>({ lang: "en", t: (en) => en });
export const useAdvisorLocale = () => useContext(Locale);
const navigation = [
  ["ad2", "Caseload", "الطلاب", Users],
  ["ad3", "Student overview", "نظرة على الطالب", Activity],
  ["ad5", "Early warning", "تنبيهات مبكرة", Bell],
  ["ad4", "Nudges", "رسائل الدعم", Send],
  ["ad6", "Academic planning", "التخطيط الأكاديمي", Route],
  ["ad1", "Role & privacy", "الدور والخصوصية", ShieldCheck],
] as const;
/** `live`: no demo student or course picker; shell labels describe the backend instead of the simulation. */
export function AdvisorLayout({ children, live = false }: { children: ReactNode; live?: boolean }) {
  const [lang, setLang] = useState<Language>("en");
  const tabs = useRef<HTMLElement>(null);
  const path = usePathname();
  const t = (en: string, ar: string) => (lang === "ar" ? ar : en);
  useEffect(() => {
    const nav = tabs.current;
    const active = nav?.querySelector('[aria-current="page"]');
    if (!nav || !active) return;
    const revealActive = () => {
      const visible = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < visible.left) nav.scrollBy({ left: tab.left - visible.left });
      else if (tab.right > visible.right) nav.scrollBy({ left: tab.right - visible.right });
    };
    const observer = new ResizeObserver(revealActive);
    observer.observe(nav);
    observer.observe(active);
    return () => observer.disconnect();
  }, [path, lang]);
  return (
    <Locale.Provider value={{ lang, t }}>
      <div
        className={styles.root}
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
      >
        <ShellCopyContext.Provider
          value={{
            text: withLiveCopy(
              (value) => (lang === "ar" ? (shellArabic[value] ?? value) : value),
              live,
              lang,
            ),
            name: (id, fallback) =>
              lang === "ar" ? nameOf(id, lang) : fallback,
            direction: lang === "ar" ? "rtl" : "ltr",
          }}
        >
          <AppShell role="advisor" studentWorkspace={live}>
            <div className={`notch-type-body ${styles.portal}`}>
              <div className={styles.workspaceBar}>
                <span>
                  <span className={styles.liveDot} />
                  {t("ACADEMIC ADVISING", "الإرشاد الأكاديمي")}
                </span>
                <span className="inline-flex items-center gap-2">
                  <CurrentTermBadge language={lang} />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setLang(lang === "en" ? "ar" : "en")}
                  >
                    <Globe2 aria-hidden="true" />
                    <span lang={lang === "en" ? "ar" : "en"}>
                      {lang === "en" ? "العربية" : "English"}
                    </span>
                  </Button>
                </span>
              </div>
              <nav
                ref={tabs}
                className={styles.tabs}
                aria-label={t("Advisor screens", "شاشات المرشد")}
              >
                {navigation.map(([id, en, ar, Icon]) => (
                  <Link
                    key={id}
                    className="notch-type-navigation"
                    href={`/advisor/${id}`}
                    aria-current={
                      path.endsWith(id) || (id === "ad2" && path === "/advisor")
                        ? "page"
                        : undefined
                    }
                  >
                    <Icon size={24} aria-hidden="true" />
                    {t(en, ar)}
                  </Link>
                ))}
              </nav>
              {children}
              <footer className={styles.footer}>
                <ShieldCheck size={16} aria-hidden="true" />
                {live
                  ? t("Assigned students only · Private tutor conversations are never shown", "الطلاب المسندون فقط · لا تُعرض محادثات المعلم الخاص")
                  : t(
                      "Fictional caseload · Simulated guidance · Private tutor conversations are never shown",
                      "طلاب افتراضيون · إرشادات محاكاة · لا تُعرض محادثات المعلم الخاص",
                    )}
              </footer>
            </div>
          </AppShell>
        </ShellCopyContext.Provider>
      </div>
    </Locale.Provider>
  );
}
