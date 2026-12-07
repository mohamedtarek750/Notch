"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import { studentHomePreviewEnabled } from "@/services/student-home-preview";
import type { Bilingual, Me, Role } from "@/services/api-types";
import { homeFor } from "@/services/live-views";
import { StudentPortalLayout, useStudent } from "@/features/student/portal/context";

type Language = "en" | "ar";
type Translate = (en: string, ar: string) => string;
type Session = { me: Me; setMe: (me: Me) => void; language: Language; t: Translate; text: (value: Bilingual) => string };
export const SessionContext = createContext<Session | null>(null);

const NAV: Record<Role, { href: string; en: string; ar: string }[]> = {
  student: [{ href: "/student/st14", en: "Exam plan", ar: "خطة الامتحان" }, { href: "/student/st15", en: "Mock exam", ar: "الاختبار التجريبي" }, { href: "/student/st19", en: "Post-test", ar: "الاختبار البعدي" }, { href: "/student/st20", en: "Survey", ar: "الاستبيان" }, { href: "/student/courses", en: "Courses", ar: "المقررات" }, { href: "/student/chatbot", en: "Tutor", ar: "المدرّس الذكي" }, { href: "/student/st2", en: "Consent & Privacy", ar: "الموافقة والخصوصية" }],
  instructor: [
    { href: "/instructor/approvals", en: "Review queue", ar: "قائمة المراجعة" },
    { href: "/instructor/assessments", en: "Question bank", ar: "بنك الأسئلة" },
    { href: "/instructor/settings", en: "Settings", ar: "الإعدادات" },
  ],
  advisor: [{ href: "/advisor/ad2", en: "Caseload", ar: "الطلاب" }],
};
const DEMO_HOME: Record<Role, string> = { student: "/student/dashboard", instructor: "/instructor/dashboard", advisor: "/advisor/ad1" };

export function useLiveSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Live student session is unavailable.");
  return session;
}

export function ApiFeedback({ error, t }: { error: unknown; t: Translate }) {
  if (!error) return null;
  const message = error instanceof ApiError
    ? error.code === "consent_required"
      ? t("Course consent is required before practice. Give it on the Consent & Privacy page.", "موافقة المشاركة في المقرر مطلوبة قبل التدريب. يمكنك إعطاؤها من صفحة الموافقة والخصوصية.")
      : error.code === "no_practice_questions" || error.code === "not_published"
        ? t("No practice questions have been published for this selection yet.", "لم تُنشر أسئلة تدريب لهذا الاختيار بعد.")
      : error.code === "practice_exhausted"
        ? t("You’ve answered all the available questions for this selection.", "أجبت عن جميع الأسئلة المتاحة لهذا الاختيار.")
      : error.code === "no_exam_questions"
        ? t("No Exam Preparation questions are available for this exam yet.", "لا توجد أسئلة تحضير متاحة لهذا الامتحان بعد.")
      : error.code === "invalid_credentials"
        ? t("The email or password is incorrect.", "البريد الإلكتروني أو كلمة المرور غير صحيحة.")
      : error.status === 401
        ? t("Your session has expired. Sign in to continue.", "انتهت جلستك. سجل الدخول للمتابعة.")
        : error.message
    : t("The request could not be completed. Check your connection and retry.", "تعذر إكمال الطلب. تحقق من اتصالك وحاول مجدداً.");
  return <div role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-danger-ink">
    <p>{message}</p>
    {error instanceof ApiError && error.status === 401 && error.code !== "invalid_credentials" && <Link className="mt-2 inline-block underline" href="/login">{t("Sign in", "تسجيل الدخول")}</Link>}
    {error instanceof ApiError && error.code === "consent_required" && <Link className="mt-2 inline-block underline" href="/student/st2">{t("Open Consent & Privacy", "فتح صفحة الموافقة والخصوصية")}</Link>}
  </div>;
}

function LoginForm({ onSuccess, t }: { onSuccess: (me: Me) => void; t: Translate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return <Card className="mx-auto w-full max-w-md">
    <CardHeader><CardTitle>{t("Sign in", "تسجيل الدخول")}</CardTitle></CardHeader>
    <CardContent>
      <form className="space-y-5" onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const values = new FormData(form);
        setBusy(true); setError(null);
        try {
          const me = await api.login(String(values.get("email") ?? "").trim(), String(values.get("password") ?? ""));
          form.reset();
          onSuccess(me);
        } catch (e) { setError(e); } finally { setBusy(false); }
      }}>
        <label className="block space-y-2"><span>{t("University email", "البريد الجامعي")}</span><input required name="email" type="email" autoComplete="username" className="min-h-11 w-full rounded-lg border bg-background px-3" disabled={busy} /></label>
        <label className="block space-y-2"><span>{t("Password", "كلمة المرور")}</span><input required name="password" type="password" autoComplete="current-password" className="min-h-11 w-full rounded-lg border bg-background px-3" disabled={busy} /></label>
        <ApiFeedback error={error} t={t} />
        <Button type="submit" className="min-h-11 w-full" disabled={busy}>{busy ? t("Signing in…", "جارٍ تسجيل الدخول…") : t("Sign in", "تسجيل الدخول")}</Button>
      </form>
    </CardContent>
  </Card>;
}

export function LiveWorkspace({ children, requiredRole }: { children: React.ReactNode; requiredRole?: Role }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState<Language>("en");
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const t: Translate = (en, ar) => language === "ar" ? ar : en;
  const role: Role = me && me.role !== "admin" ? me.role : requiredRole ?? "student";

  useEffect(() => {
    let active = true;
    api.me().then(account => {
      if (active) { setMe(account); setLanguage(account.preferences?.ui_language ?? "en"); setError(null); }
    }).catch(e => {
      if (active && !(e instanceof ApiError && e.status === 401)) setError(e);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!me || me.role !== "student") return;
    const onboarding = pathname === "/student/onboarding";
    if (!me.onboarding_completed && !onboarding) router.replace("/student/onboarding");
    else if (me.onboarding_completed && pathname === "/student") return;
  }, [me, pathname, router]);

  return <div className="min-h-dvh" lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
    <a href="#live-main" className="sr-only focus:not-sr-only">{t("Skip to main content", "انتقل إلى المحتوى")}</a>
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
        <Link href={homeFor(role)} className="text-xl font-semibold text-primary">Notch</Link>
        <nav aria-label={t("Main navigation", "التنقل الرئيسي")} className="flex flex-wrap items-center gap-4">
          {NAV[role].map(link => <Link key={link.href} href={link.href} className="font-medium underline-offset-4 hover:underline">{t(link.en, link.ar)}</Link>)}
          <Link href={DEMO_HOME[role]} className="text-sm text-muted-foreground">{t("Demo features", "الميزات التجريبية")}</Link>
          <div className="flex items-center gap-2 text-sm"><label htmlFor="live-language">{t("Language", "اللغة")}</label><select id="live-language" className="min-h-11 rounded-lg border bg-background px-2" value={language} onChange={e => setLanguage(e.target.value as Language)}><option value="en">English</option><option value="ar">العربية</option></select></div>
          {me && <Button variant="outline" disabled={loggingOut} onClick={async () => {
            setLoggingOut(true); setError(null);
            try { await api.logout(); setMe(null); } catch (e) { setError(e); } finally { setLoggingOut(false); }
          }}>{t("Sign out", "تسجيل الخروج")}</Button>}
        </nav>
      </div>
    </header>
    <main id="live-main" className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      {loading ? <p role="status">{t("Loading your account…", "جارٍ تحميل حسابك…")}</p> : <>
        <ApiFeedback error={error} t={t} />
        {!me && error ? <Button onClick={() => { setLoading(true); setError(null); setReload(n => n + 1); }}>{t("Retry", "حاول مجدداً")}</Button>
          : !me ? <LoginForm t={t} onSuccess={account => { setMe(account); setLanguage(account.preferences?.ui_language ?? language); }} />
          : <SessionContext.Provider value={{ me, setMe, language, t, text: value => value[language] }}>
            <p className="text-sm text-muted-foreground">{me.name[language]}</p>
            {requiredRole && me.role !== requiredRole
              ? <div className="space-y-3"><p role="alert">{t("This area is not available for your role.", "هذه المساحة غير متاحة لدورك.")}</p><Link className="underline" href={homeFor(me.role)}>{t("Go to your workspace", "الانتقال إلى مساحتك")}</Link></div>
              : children}
          </SessionContext.Provider>}
      </>}
    </main>
  </div>;
}

/**
 * Live session for a portal that keeps its own Notch Demo shell: loads /me, sends signed-out visitors to
 * /login, and provides the same session as LiveWorkspace (so useLiveSession and LiveSessionGate work) without
 * drawing the plain live header.
 */
export function LiveSessionProvider({ children, requiredRole, language = "en" }: { children: React.ReactNode; requiredRole: Role; language?: Language }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api.me().then(account => { if (active) setMe(account); }).catch(e => {
      if (!active) return;
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
      else setFailed(true);
    });
    return () => { active = false; };
  }, [router]);
  useEffect(() => {
    if (!me || me.role !== "student") return;
    if (!me.onboarding_completed && pathname !== "/student/onboarding") router.replace("/student/onboarding");
  }, [me, pathname, router]);
  const t: Translate = (en, ar) => language === "ar" ? ar : en;
  if (failed) return <main className="mx-auto max-w-xl p-8"><p role="alert" className="rounded-xl border border-danger bg-danger-soft p-4 text-danger-ink">{t("Your account could not be loaded. Check the connection and reload.", "تعذّر تحميل حسابك. تحقّق من الاتصال وأعد التحميل.")} <Link className="underline" href="/login">{t("Sign in", "تسجيل الدخول")}</Link></p></main>;
  if (!me) return <div className="min-h-dvh bg-background p-8"><p role="status" className="sr-only">{t("Loading your account…", "جارٍ تحميل حسابك…")}</p><div className="h-12 w-48 animate-pulse rounded-xl bg-muted" /></div>;
  if (me.role !== requiredRole) return <main className="mx-auto max-w-xl space-y-3 p-8"><p role="alert">{t("This area is not available for your role.", "هذه المساحة غير متاحة لدورك.")}</p><Link className="underline" href={homeFor(me.role)}>{t("Go to your workspace", "الانتقال إلى مساحتك")}</Link></main>;
  return <SessionContext.Provider value={{ me, setMe, language, t, text: value => value[language] }}>{children}</SessionContext.Provider>;
}

/** Page-level marker in the student and advisor shells: real backend data, or sample data. */
export function DataBanner({ kind, language = "en" }: { kind: "real" | "simulated"; language?: Language }) {
  const ar = language === "ar";
  if (kind === "real") return null; // Real data is the norm now; only sample screens are marked.
  return <div role="note" data-testid="simulated-badge" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-ai/25 bg-ai-soft px-4 py-3 text-sm text-ai-ink">
    <span className="inline-flex items-center rounded-full bg-ai px-2.5 py-0.5 text-xs font-semibold text-white">{ar ? "محاكاة" : "Simulated"}</span>
    <span>{ar ? "تستخدم هذه الشاشة بيانات تجريبية ولا تُحفظ على خادم نوتش." : "This screen uses sample data and is not saved to the Notch backend."}</span>
  </div>;
}

/** Student routes that read the Notch backend in live mode; every other student screen keeps sample data. */
const STUDENT_LIVE = [/^\/student$/, /^\/student\/courses$/, /^\/student\/courses\/[^/]+(?:\/(?:practice|path|progress|overview|materials|assessments|grades|labs|submissions|announcements|lectures(?:\/[^/]+)?))?$/, /^\/student\/st9$/, /^\/student\/chatbot$/, /^\/student\/roadmap$/, /^\/student\/dashboard$/, /^\/student\/st(2|3|14|15|18|19|20)$/];

/** Live mode keeps the Notch student portal shell and adds a Real data or Simulated banner per screen. */
export function StudentModeLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { language } = useStudent();
  if (!isLiveMode()) return <StudentPortalLayout>{children}</StudentPortalLayout>;
  if (path === "/student/onboarding") return <LiveSessionProvider requiredRole="student" language={language}>
    <div className="min-h-dvh bg-background">{children}</div>
  </LiveSessionProvider>;
  return <LiveSessionProvider requiredRole="student" language={language}>
    <StudentPortalLayout live>{path !== "/student" && path !== "/student/personalized-learning" && path !== "/student/courses/fixture-classification/lectures/sample" && <StudentBanner real={STUDENT_LIVE.some(re => re.test(path))} />}{children}</StudentPortalLayout>
  </LiveSessionProvider>;
}

function StudentBanner({ real }: { real: boolean }) {
  const { language } = useStudent();
  return <DataBanner kind={real && !studentHomePreviewEnabled() ? "real" : "simulated"} language={language === "ar" ? "ar" : "en"} />;
}

export function SignedInNotice() {
  const { t, me } = useLiveSession();
  const router = useRouter();
  useEffect(() => { router.replace(homeFor(me.role)); }, [me.role, router]);
  return <><p role="status">{t("You are signed in.", "تم تسجيل دخولك.")}</p><Link href={homeFor(me.role)} className="underline">{t("Continue", "متابعة")}</Link></>;
}

/** Renders children inside the live session, adding the live shell only when no layout provides it yet. */
export function LiveSessionGate({ children, requiredRole }: { children: React.ReactNode; requiredRole?: Role }) {
  return useContext(SessionContext) ? <>{children}</> : <LiveWorkspace requiredRole={requiredRole}>{children}</LiveWorkspace>;
}
