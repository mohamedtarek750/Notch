"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Languages, Loader2 } from "lucide-react";
import { BrandWordmark } from "@/components/layout/brand";
import { AppearanceControl } from "@/components/layout/appearance";
import { Button } from "@/components/ui/button";
import { ApiError, createApiClient } from "@/services/api-client";
import { homeFor } from "@/services/live-views";

type Language = "en" | "ar";
const languageKey = "notch-login-language";

const COPY = {
  en: {
    title: "Sign in to Notch", subtitle: "Use your university account to continue.",
    email: "University email", password: "Password", show: "Show password", hide: "Hide password",
    submit: "Sign in", submitting: "Signing in…", checking: "Checking your session…",
    language: "Language", invalid: "The email or password is incorrect. Check them and try again.",
    limited: "Too many sign-in attempts.", wait: (s: string) => `Try again in ${s}.`, waitLater: "Try again in a few minutes.",
    failed: "We could not sign you in. Check your connection and try again.",
  },
  ar: {
    title: "تسجيل الدخول إلى نوتش", subtitle: "استخدم حسابك الجامعي للمتابعة.",
    email: "البريد الجامعي", password: "كلمة المرور", show: "إظهار كلمة المرور", hide: "إخفاء كلمة المرور",
    submit: "تسجيل الدخول", submitting: "جارٍ تسجيل الدخول…", checking: "جارٍ التحقق من جلستك…",
    language: "اللغة", invalid: "البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق منهما وحاول مجدداً.",
    limited: "محاولات تسجيل دخول كثيرة جداً.", wait: (s: string) => `حاول مجدداً بعد ${s}.`, waitLater: "حاول مجدداً بعد بضع دقائق.",
    failed: "تعذر تسجيل دخولك. تحقق من اتصالك وحاول مجدداً.",
  },
} as const;

function waitText(seconds: number, language: Language) {
  if (seconds < 60) return language === "ar" ? `${seconds} ثانية` : `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return language === "ar" ? `${minutes} دقيقة` : `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** The shared client does not expose response headers, so this one records Retry-After from the same fetch. */
let retryAfter: number | null = null;
const loginClient = createApiClient({
  fetch: async (...args) => {
    const response = await fetch(...args);
    const value = Number(response.headers.get("Retry-After"));
    retryAfter = response.status === 429 && Number.isFinite(value) && value > 0 ? Math.ceil(value) : null;
    return response;
  },
});

type Failure = { kind: "invalid" | "limited" | "failed"; wait: number | null };

function classify(error: unknown): Failure {
  if (error instanceof ApiError && error.status === 429) return { kind: "limited", wait: retryAfter };
  if (error instanceof ApiError && (error.status === 401 || error.code === "invalid_credentials")) return { kind: "invalid", wait: null };
  return { kind: "failed", wait: null };
}

const field = "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-[invalid=true]:border-danger";

export function LoginScreen() {
  const router = useRouter();
  const ids = { email: useId(), password: useId(), error: useId() };
  const [language, setLanguage] = useState<Language>("en");
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const t = COPY[language];

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      try { if (active && localStorage.getItem(languageKey) === "ar") setLanguage("ar"); } catch { /* default language applies */ }
    });
    loginClient.me().then(me => { if (active) router.replace(me.role === "student" && !me.onboarding_completed ? "/student/onboarding" : homeFor(me.role)); })
      .catch(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [router]);

  function chooseLanguage(next: Language) {
    setLanguage(next);
    try { localStorage.setItem(languageKey, next); } catch { /* choice still applies for this visit */ }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    setBusy(true); setFailure(null);
    try {
      const me = await loginClient.login(String(values.get("email") ?? "").trim(), String(values.get("password") ?? ""));
      router.replace(me.role === "student" && !me.onboarding_completed ? "/student/onboarding" : homeFor(me.role));
    } catch (error) {
      setFailure(classify(error));
      setBusy(false);
    }
  }

  const message = failure && (failure.kind === "invalid" ? t.invalid : failure.kind === "failed" ? t.failed
    : <>{t.limited} {failure.wait ? t.wait(waitText(failure.wait, language)) : t.waitLater}</>);

  return (
    <div lang={language} dir={language === "ar" ? "rtl" : "ltr"} className="relative flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="absolute end-4 top-4 flex items-center gap-1 sm:end-6 sm:top-5">
        <AppearanceControl />
        <label className="relative flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring hover:bg-muted">
          <Languages className="size-4" aria-hidden="true" />
          <select aria-label={t.language} value={language} onChange={e => chooseLanguage(e.target.value as Language)} className="cursor-pointer appearance-none bg-transparent text-foreground outline-none">
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
      </div>

      <main className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <BrandWordmark className="w-40" />
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.subtitle}</p>
          {checking ? (
            <p role="status" className="mt-8 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t.checking}</p>
          ) : (
            <form className="mt-6 space-y-5" onSubmit={submit}>
              <div className="space-y-2">
                <label htmlFor={ids.email} className="text-sm font-medium">{t.email}</label>
                <input id={ids.email} name="email" type="email" required autoComplete="username" autoFocus dir="ltr" disabled={busy}
                  aria-invalid={failure ? true : undefined} aria-describedby={failure ? ids.error : undefined} className={field} />
              </div>
              <div className="space-y-2">
                <label htmlFor={ids.password} className="text-sm font-medium">{t.password}</label>
                <div className="relative">
                  <input id={ids.password} name="password" type={reveal ? "text" : "password"} required autoComplete="current-password" dir="ltr" disabled={busy}
                    aria-invalid={failure ? true : undefined} aria-describedby={failure ? ids.error : undefined} className={`${field} pr-12`} />
                  <button type="button" onClick={() => setReveal(v => !v)} aria-pressed={reveal} aria-label={reveal ? t.hide : t.show}
                    className="absolute right-1 top-1 grid size-9 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {reveal ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
              {message && <div id={ids.error} role="alert" className="rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger-ink">{message}</div>}
              <Button type="submit" size="lg" className="w-full" disabled={busy} aria-busy={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{busy ? t.submitting : t.submit}
              </Button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
