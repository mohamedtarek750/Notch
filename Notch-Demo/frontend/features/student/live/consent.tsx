"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Info, LockKeyhole, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/services/api-client";
import type { Bilingual, Me } from "@/services/api-types";
import { ApiFeedback, useLiveSession } from "./workspace";

type Status = Me["courses"][number]["consent"];

const WITHDRAW_WARNING = {
  en: "Withdrawing permanently separates the activity recorded in this course from your account. This cannot be undone. Withdraw consent?",
  ar: "سحب الموافقة يفصل نهائياً النشاط المسجّل في هذا المقرر عن حسابك، ولا يمكن التراجع عن ذلك. هل تريد سحب الموافقة؟",
};

/** ST2 in live mode: the student's own per-course consent, read from GET /me and changed through POST /consent. */
export function LiveStudentConsent() {
  const { me, setMe, t, language } = useLiveSession();
  const [titles, setTitles] = useState<Record<string, Bilingual & { code?: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);
  const courses = me.courses.filter(course => course.access_role === "student");
  const version = me.consent_version;

  useEffect(() => {
    let active = true;
    api.courses().then(page => {
      if (active) setTitles(Object.fromEntries(page.items.map(course => [course.id, { ...course.title, code: course.code }])));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function change(courseId: string, action: "accept" | "withdraw") {
    if (!version || busy) return;
    if (action === "withdraw" && !window.confirm(t(WITHDRAW_WARNING.en, WITHDRAW_WARNING.ar))) return;
    setBusy(courseId);
    setError(null);
    setDone(null);
    try {
      setMe(await api.consent(courseId, action, version));
      setDone(courseId);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(null);
    }
  }

  const label = (status: Status) => status === "active"
    ? t("Consent given", "تمت الموافقة")
    : status === "withdrawn" ? t("Consent withdrawn", "تم سحب الموافقة") : t("No consent yet", "لم تتم الموافقة بعد");

  return <div className="mx-auto w-full max-w-4xl">
    <PageHeader
      eyebrow={t("ST2 · Consent & Privacy", "ST2 · الموافقة والخصوصية")}
      title={t("Your privacy matters", "خصوصيتك تهمنا")}
      description={t("Practice, hints and the AI tutor record your learning activity in a course only after you consent for that course.",
        "لا يسجّل التدريب والتلميحات والمساعد الذكي نشاط تعلّمك في مقرر إلا بعد موافقتك على ذلك المقرر.")}
    />
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" aria-hidden="true" /></div>
            <div>
              <CardTitle>{t("Course participation consent", "موافقة المشاركة في المقرر")}</CardTitle>
              <CardDescription>{t("Required for practice, hints and the AI tutor in each course.", "مطلوبة للتدريب والتلميحات والمساعد الذكي في كل مقرر.")}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm leading-6 text-muted-foreground">
            {t("By consenting you agree that Notch records your answers, hints, explanations you open and questions you ask the AI tutor in this course, and uses them to personalize your learning. You can withdraw at any time; withdrawing permanently separates the recorded activity from your account.",
              "بموافقتك تقبل أن تسجّل نوتش إجاباتك والتلميحات والشروح التي تفتحها والأسئلة التي تطرحها على المساعد الذكي في هذا المقرر، وتستخدمها لتخصيص تعلّمك. يمكنك سحب الموافقة في أي وقت، والسحب يفصل النشاط المسجّل عن حسابك نهائياً.")}
          </p>
          {!version && <p role="alert" className="text-sm text-danger-ink">{t("Consent cannot be recorded right now. Reload the page and try again.", "تعذر تسجيل الموافقة الآن. أعد تحميل الصفحة وحاول مجدداً.")}</p>}
          {courses.length === 0
            ? <p className="text-sm text-muted-foreground">{t("You are not enrolled in any course yet.", "لست مسجلاً في أي مقرر بعد.")} <Link className="underline" href="/student/courses">{t("Browse courses", "تصفح المقررات")}</Link></p>
            : <ul className="space-y-3">{courses.map(course => {
              const title = titles[course.course_id];
              const active = course.consent === "active";
              return <li key={course.course_id} className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">{title ? `${title.code ? `${title.code} · ` : ""}${title[language]}` : course.course_id}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    {active ? <CheckCircle2 className="size-4 text-success-ink" aria-hidden="true" /> : <Info className="size-4" aria-hidden="true" />}
                    {label(course.consent)}
                  </p>
                  {done === course.course_id && <p role="status" className="mt-1 text-sm text-success-ink">{t("Saved.", "تم الحفظ.")}</p>}
                </div>
                {active
                  ? <Button variant="outline" disabled={!version || busy !== null} onClick={() => void change(course.course_id, "withdraw")}>{busy === course.course_id ? t("Saving…", "جارٍ الحفظ…") : t("Withdraw consent", "سحب الموافقة")}</Button>
                  : <Button disabled={!version || busy !== null} onClick={() => void change(course.course_id, "accept")}>{busy === course.course_id ? t("Saving…", "جارٍ الحفظ…") : t("I consent", "أوافق")}</Button>}
              </li>;
            })}</ul>}
          <ApiFeedback error={error} t={t} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <LockKeyhole className="size-5 text-primary" aria-hidden="true" />
            <CardTitle>{t("Privacy information", "معلومات الخصوصية")}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-6 text-muted-foreground">
          <p>{t("Consent is given separately for each course and covers that course only.", "تُعطى الموافقة لكل مقرر على حدة وتشمل ذلك المقرر فقط.")}</p>
          <p>{t("Practice results and mastery estimates support your learning; they are not official grades.", "نتائج التدريب وتقديرات الإتقان تدعم تعلّمك، وليست درجات رسمية.")}</p>
        </CardContent>
      </Card>
    </div>
  </div>;
}
