"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CircleDot } from "lucide-react";
import { api } from "@/services/api-client";
import type { LearningOverview } from "@/services/api-types";
import { useStudent } from "@/features/student/portal/context";
import { gapRows, gapText } from "./gap-model";

/** Dashboard learning gaps: developing concepts and prerequisite gaps from checks (Phase 5 episodes). */
export function LearningGaps() {
  const { t, language } = useStudent();
  const [state, setState] = useState<{ data?: LearningOverview; error?: boolean }>({});
  useEffect(() => {
    let active = true;
    api.learningOverview().then(data => { if (active) setState({ data }); })
      .catch(() => { if (active) setState({ error: true }); });
    return () => { active = false; };
  }, []);
  const label = (value: { en: string; ar: string }) => value[language === "ar" ? "ar" : "en"] || value.en;
  const rows = state.data ? gapRows(state.data) : [];
  const courses = state.data?.courses.filter(course => course.published) ?? [];
  return <section aria-labelledby="learning-gaps-title" className="space-y-5" data-testid="dashboard-learning-gaps">
    <div><h2 id="learning-gaps-title" className="text-2xl font-semibold">{t("Learning gaps", "فجوات التعلّم")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("Weak concepts come from your answers; prerequisite gaps only from a prerequisite check. Unassessed concepts are not labelled weak.", "تأتي المفاهيم الضعيفة من إجاباتك، وفجوات المتطلبات السابقة من فحص المتطلب فقط. لا تُصنّف المفاهيم غير المقيّمة على أنها ضعيفة.")}</p></div>
    {!state.data && !state.error ? <div aria-busy="true" className="h-32 animate-pulse rounded-2xl bg-muted" /> : state.error ?
      <p role="alert" className="rounded-2xl border p-5">{t("Learning gaps could not be loaded.", "تعذّر تحميل فجوات التعلّم.")}</p> :
      <>{rows.length ? <ul className="grid gap-4 md:grid-cols-2">{rows.map(row => {
        const text = gapText(row, t);
        const Icon = text.tone === "rose" ? AlertTriangle : CircleDot;
        return <li key={row.key} data-kind={row.kind} className={`rounded-2xl border bg-card p-5 ${text.tone === "rose" ? "border-danger/40" : "border-warning/40"}`}>
          <p className="text-xs text-muted-foreground">{label(row.courseTitle)}</p>
          <h3 className="mt-1 text-lg font-semibold"><bdi>{label(row.prerequisite ?? row.concept)}</bdi></h3>
          {row.prerequisite && <p className="text-sm text-muted-foreground">{t("Needed for", "مطلوب لـ")} <bdi>{label(row.concept)}</bdi></p>}
          <p className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${text.tone === "rose" ? "bg-danger-soft text-danger-ink" : "bg-warning-soft text-warning-ink"}`}><Icon className="size-3.5" aria-hidden="true" />{text.label}</p>
          <p className="mt-2 text-sm text-muted-foreground">{text.explain}</p>
          <Link className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline" href={row.href}>{text.action}</Link>
        </li>;
      })}</ul> : <p role="status" className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">{t("No learning gaps are shown by your current evidence.", "لا تُظهر أدلتك الحالية فجوات تعلّم.")}</p>}
      {courses.some(course => course.bands.insufficient_evidence > 0) && <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">{t("Some concepts need more independent answers before they can be assessed. They are not counted as confirmed practice needs.", "تحتاج بعض المفاهيم إلى إجابات مستقلة أكثر قبل تقييمها. ولا تُحسب ضمن احتياجات التدريب المؤكدة.")}</p>}
      <p className="text-xs text-muted-foreground">{t("Retention reviews are not scheduled yet: no approved review policy exists.", "لا تُجدول مراجعات التثبيت بعد لعدم وجود سياسة مراجعة معتمدة.")}</p></>}
  </section>;
}

/** Official grades: only the instructor's gradebook is authoritative, and it is not connected. Mastery is never a grade. */
export function OfficialGrades() {
  const { t } = useStudent();
  return <section aria-labelledby="official-grades-title" className="rounded-2xl border bg-card p-5 sm:p-6" data-testid="official-grades">
    <h2 id="official-grades-title" className="text-xl font-semibold">{t("Official grades", "الدرجات الرسمية")}</h2>
    <p className="mt-2 text-sm text-muted-foreground">{t("Official grades are not available yet: the instructor gradebook is not connected to the student portal.", "الدرجات الرسمية غير متاحة بعد: سجل درجات المدرس غير مربوط ببوابة الطالب.")}</p>
    <p className="mt-2 text-sm text-muted-foreground">{t("Mastery estimates on this page are learning evidence, not grades. A missing grade is not zero.", "تقديرات الإتقان في هذه الصفحة أدلة تعلّم وليست درجات. الدرجة غير المتاحة لا تعني صفرًا.")}</p>
  </section>;
}
