"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ShellCopyContext } from "@/components/layout/shell-copy";
import { withLiveCopy } from "@/lib/live-shell-copy";
import { AppShell } from "@/components/layout/app-shell";
import { StudentJourneyNavigation } from "@/features/student/student-journey-navigation";
import { useDemo } from "@/store/demo";
import { useHydrated } from "@/hooks/use-hydrated";
import { initialStudents } from "@/data/fixtures";
import { useStudentPortal, emptyProfile } from "./store";
import { Diagnostic } from "./diagnostic";
import type { Copy } from "./data";

const ReadyContext = createContext(false);
const shellArabic: Record<string, string> = {
  Student: "الطالب",
  "Student Portal": "بوابة الطالب",
  Home: "الرئيسية",
  Dashboard: "لوحة المتابعة",
  Courses: "المقررات",
  Chatbot: "المساعد الذكي",
  Roadmap: "الخريطة الأكاديمية",
  Primary: "التنقل الرئيسي",
  Portals: "التنقل",
  "Skip to main content": "انتقل إلى المحتوى",
  "Simulation mode": "وضع المحاكاة",
  "Fictional students. Progress is simulated and stays in this browser.":
    "طلاب خياليون. يُحفظ التقدم التجريبي في هذا المتصفح.",
  "Collapse sidebar": "طي القائمة الجانبية",
  "Expand sidebar": "توسيع القائمة الجانبية",
  Appearance: "المظهر",
  "Switch to light mode": "التبديل إلى المظهر الفاتح",
  "Switch to dark mode": "التبديل إلى المظهر الداكن",
  "System appearance": "مظهر النظام",
  Light: "فاتح",
  Dark: "داكن",
  "Demo · Simulated": "عرض تجريبي · محاكاة",
  "All people and outcomes are fictional and simulated":
    "جميع الأشخاص والنتائج خيالية وتجريبية",
  "Open navigation": "فتح القائمة",
  "Close navigation": "إغلاق القائمة",
  Navigation: "التنقل",
  "Switch between the demo portals.": "التنقل بين صفحات المنصة.",
  "Notch demo home": "صفحة نوتش التجريبية",
  Breadcrumb: "مسار التنقل",
};
export function useStudent() {
  const language = useStudentPortal((s) => s.language);
  const id = useDemo((s) => s.studentId);
  const student =
    useDemo((s) => s.students.find((p) => p.id === id)) ?? initialStudents[0];
  const profile = useStudentPortal((s) => s.profiles[id]) ?? emptyProfile;
  const ready = useContext(ReadyContext);
  const t = (en: string | Copy, ar?: string) =>
    typeof en === "string"
      ? language === "ar"
        ? (ar ?? shellArabic[en] ?? en)
        : en
      : en[language === "ar" ? 1 : 0];
  const date = (
    value: string,
    options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
  ) =>
    new Intl.DateTimeFormat(language === "ar" ? "ar-EG" : "en-GB", {
      timeZone: "Africa/Cairo",
      ...options,
    }).format(new Date(value));
  return { language, student, profile, ready, t, date };
}
export function StudentPortalLayout({
  children,
  live = false,
}: {
  children: React.ReactNode;
  /** Live mode: no demo student picker or demo diagnostic prompt; shell labels describe the backend. */
  live?: boolean;
}) {
  const language = useStudentPortal((s) => s.language);
  const unavailable = useStudentPortal((s) => s.storageUnavailable);
  const [ready, setReady] = useState(false);
  const sharedReady = useHydrated();
  const pathname = usePathname();
  const legacy = /^\/student\/st\d+/.test(pathname);
  // A live lecture opens the learning workspace, which draws its own header (logo, language, theme, account).
  const lectureRoute = /^\/student\/courses\/[^/]+\/lectures\/[^/]+$/.test(pathname);
  useEffect(() => {
    void Promise.resolve(useStudentPortal.persist.rehydrate()).finally(() =>
      setReady(true),
    );
  }, []);
  useEffect(() => {
    const html = document.documentElement;
    const previous = { lang: html.lang, dir: html.dir };
    html.lang = language;
    html.dir = language === "ar" ? "rtl" : "ltr";
    return () => {
      html.lang = previous.lang;
      html.dir = previous.dir;
    };
  }, [language]);
  return (
    <ReadyContext.Provider value={ready && sharedReady}>
      <ShellCopyContext.Provider
        value={{
          text: withLiveCopy(
            (value) => (language === "ar" ? (shellArabic[value] ?? value) : value),
            live,
            language === "ar" ? "ar" : "en",
          ),
          name: (_id, fallback) => fallback,
          direction: language === "ar" ? "rtl" : "ltr",
        }}
      >
        <AppShell role="student" studentWorkspace={live || !legacy} focused={lectureRoute || pathname === "/student/personalized-learning" || pathname === "/student/courses/fixture-classification/lectures/sample"}
          bare={live && lectureRoute && pathname !== "/student/courses/fixture-classification/lectures/sample"}>
          {unavailable && (
            <p
              role="status"
              className="mb-4 rounded-lg bg-warning-soft p-3 text-sm text-warning"
            >
              {language === "ar"
                ? "التخزين غير متاح. ستظل التغييرات لهذه الزيارة فقط."
                : "Browser storage is unavailable. Changes will last for this visit only."}
            </p>
          )}
          {legacy && <StudentJourneyNavigation />}
          {children}
          {!legacy && !live && <Diagnostic />}
        </AppShell>
      </ShellCopyContext.Provider>
    </ReadyContext.Provider>
  );
}
