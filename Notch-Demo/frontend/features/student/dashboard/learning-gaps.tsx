"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/services/api-client";
import type { LearningOverview } from "@/services/api-types";
import { useStudent } from "@/features/student/portal/context";

/** Focused Dashboard view of the backend's established evidence bands. */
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
  const courses = state.data?.courses.filter(course => course.published) ?? [];
  const focus = courses.flatMap(course => course.focus.filter(item => item.evidence_band === "developing")
    .map(item => ({ course, item })));
  return <section aria-labelledby="learning-gaps-title" className="space-y-5">
    <div><h2 id="learning-gaps-title" className="text-2xl font-semibold">{t("Learning gaps", "فجوات التعلّم")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("Practice focuses come from your published course evidence. Unassessed concepts are not labelled weak.", "تأتي مجالات التدريب من أدلة مقرراتك المنشورة. لا تُصنّف المفاهيم غير المقيّمة على أنها ضعيفة.")}</p></div>
    {!state.data && !state.error ? <div aria-busy="true" className="h-32 animate-pulse rounded-2xl bg-muted" /> : state.error ?
      <p role="alert" className="rounded-2xl border p-5">{t("Learning gaps could not be loaded.", "تعذّر تحميل فجوات التعلّم.")}</p> :
      <>{focus.length ? <ul className="grid gap-4 md:grid-cols-2">{focus.map(({ course, item }) => <li key={`${course.course_id}:${item.objective_id}`} className="rounded-2xl border bg-card p-5">
        <p className="text-xs text-muted-foreground">{label(course.title)}</p><h3 className="mt-1 text-lg font-semibold">{label(item.label)}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{t("Developing · independent answers show this concept needs targeted practice.", "قيد التطور · تشير الإجابات المستقلة إلى حاجة هذا المفهوم لتدريب موجّه.")}</p>
        <Link className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline" href={`/student/courses/${encodeURIComponent(course.course_id)}/practice?objective=${encodeURIComponent(item.objective_id)}`}>{t("Practise this concept", "تدرّب على هذا المفهوم")}</Link>
      </li>)}</ul> : <p role="status" className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">{t("No specific practice focus is available from current evidence.", "لا يوجد مجال تدريب محدد في الأدلة الحالية.")}</p>}
      {courses.some(course => course.bands.insufficient_evidence > 0) && <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">{t("Some concepts need more independent answers before they can be assessed. They are not counted as confirmed practice needs.", "تحتاج بعض المفاهيم إلى إجابات مستقلة أكثر قبل تقييمها. ولا تُحسب ضمن احتياجات التدريب المؤكدة.")}</p>}</>}
  </section>;
}
