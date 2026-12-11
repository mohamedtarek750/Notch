"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api-client";
import type { LearnableKey, Personalization, TutorStyle } from "@/services/api-types";
import { STYLE } from "@/features/student/portal/learning/strings";
import { ApiFeedback, useLiveSession } from "./workspace";

type Pair = readonly [string, string];
const KEYS: { key: LearnableKey; label: Pair }[] = [
  { key: "style", label: ["Explanation style", "أسلوب الشرح"] },
  { key: "detail", label: ["Level of detail", "مستوى التفصيل"] },
  { key: "language", label: ["Explanation language", "لغة الشرح"] },
];
const VALUES: Record<string, Pair> = {
  brief: ["Brief", "موجز"], standard: ["Standard", "متوسط"], detailed: ["Detailed", "مفصّل"],
  en: ["English", "الإنجليزية"], ar: ["Arabic", "العربية"],
  lab: ["Opened a lab", "فتح مختبر"], checkpoint: ["Asked for a graded checkpoint", "طلب سؤال تحقق محسوب"],
  understanding_check: ["Opened the understanding check", "فتح اختبار الفهم"],
};
const SIGNAL_LABELS: Record<string, Pair> = {
  style: ["Explanation style", "أسلوب الشرح"], detail: ["Level of detail", "مستوى التفصيل"],
  language: ["Explanation language", "لغة الشرح"], activity: ["Activity", "النشاط"],
};

/**
 * Phase 7 (D-LS1): what NOTCH counted from the learner's explicit lesson choices, and the controls over it.
 * Only counts and the day of the last choice exist; there is nothing else to show or hide.
 */
export function PersonalizationSettings() {
  const { t } = useLiveSession();
  const tp = (pair: readonly [string, string | null]) => t(pair[0], pair[1] ?? pair[0]);
  const [data, setData] = useState<Personalization | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    api.personalization().then(result => { if (active) setData(result); }).catch(failure => { if (active) setError(failure); });
    return () => { active = false; };
  }, []);

  async function run(change: () => Promise<Personalization>, done: string) {
    if (busy) return;
    setBusy(true); setError(null); setStatus("");
    try { setData(await change()); setStatus(done); } catch (failure) { setError(failure); } finally { setBusy(false); }
  }
  const valueLabel = (value: string) => VALUES[value] ? tp(VALUES[value]) : STYLE[value as TutorStyle] ? tp(STYLE[value as TutorStyle]) : value;

  return <section className="space-y-4 border-t pt-5" aria-labelledby="personalization-title" data-testid="personalization-settings">
    <div>
      <h2 id="personalization-title" className="text-lg font-semibold">{t("Automatic personalization", "التخصيص التلقائي")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("NOTCH counts the choices you make in a lesson's Personalize menu and the activities you open. A choice you make often becomes your lesson default. Nothing else is recorded: no study time, no answers, no guesses about how you learn.", "يعدّ نوتش الاختيارات التي تجريها في قائمة التخصيص داخل الدرس والأنشطة التي تفتحها. الاختيار الذي تكرّره يصبح الإعداد الافتراضي لدروسك. لا يُسجَّل شيء آخر: لا وقت دراسة، ولا إجابات، ولا تخمين لطريقة تعلّمك.")}</p>
    </div>
    <ApiFeedback error={error} t={t} />
    {!data ? !error && <p role="status" className="text-sm text-muted-foreground">{t("Loading…", "جارٍ التحميل…")}</p> : <>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" role="switch" checked={data.automatic} disabled={busy}
          onChange={event => void run(() => api.savePersonalization({ automatic: event.target.checked }), event.target.checked ? t("Automatic personalization is on.", "التخصيص التلقائي مفعّل.") : t("Automatic personalization is off. Nothing is counted or used.", "التخصيص التلقائي متوقف. لا يُعدّ شيء ولا يُستخدم."))} />
        {t("Learn my lesson defaults from my choices", "تعلّم إعدادات دروسي الافتراضية من اختياراتي")}
      </label>
      <fieldset className="space-y-2" disabled={busy || !data.automatic}>
        <legend className="text-sm font-medium">{t("Always use my own answer for", "استخدم إجابتي دائماً في")}</legend>
        {KEYS.map(({ key, label }) => <label key={key} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={data.locks.includes(key)}
            onChange={event => void run(() => api.savePersonalization({ locks: event.target.checked ? [...data.locks, key] : data.locks.filter(lock => lock !== key) }), t("Saved.", "تم الحفظ."))} />
          {tp(label)}{data.learned[key] && <span className="text-muted-foreground"> · {t("learned", "متعلَّم")}: {valueLabel(data.learned[key]!)}</span>}
        </label>)}
      </fieldset>
      <div className="space-y-2">
        <h3 id="personalization-counted" className="text-sm font-medium">{t("What NOTCH counted", "ما عدّه نوتش")}</h3>
        {data.signals.length === 0
          ? <p className="text-sm text-muted-foreground">{t("Nothing yet.", "لا شيء بعد.")}</p>
          : <table className="w-full text-sm" aria-labelledby="personalization-counted">
              <thead><tr className="text-start text-muted-foreground"><th scope="col" className="p-1 text-start font-normal">{t("Choice", "الاختيار")}</th><th scope="col" className="p-1 text-start font-normal">{t("Times", "المرات")}</th><th scope="col" className="p-1 text-start font-normal">{t("Last day", "آخر يوم")}</th></tr></thead>
              <tbody>{data.signals.map(signal => <tr key={`${signal.signal}:${signal.value}`} className="border-t">
                <td className="p-1">{tp(SIGNAL_LABELS[signal.signal] ?? [signal.signal, signal.signal])}: {valueLabel(signal.value)}</td>
                <td className="p-1"><bdi dir="ltr">{signal.count}</bdi></td>
                <td className="p-1"><bdi dir="ltr">{signal.last_day}</bdi></td>
              </tr>)}</tbody>
            </table>}
        <p className="text-xs text-muted-foreground">{t(`A choice becomes a default after ${data.learn_after} times, and only when you chose it more often than anything else.`, `يصبح الاختيار افتراضياً بعد ${data.learn_after} مرات، وفقط إذا اخترته أكثر من أي خيار آخر.`)}</p>
      </div>
      <Button variant="outline" disabled={busy || data.signals.length === 0} onClick={() => void run(() => api.resetPersonalization(), t("NOTCH forgot what it learned.", "نسي نوتش ما تعلّمه."))}>{t("Forget what NOTCH learned", "انسَ ما تعلّمه نوتش")}</Button>
      {/* Always present, so screen readers announce each new message. */}
      <p role="status" className="text-sm">{status}</p>
    </>}
  </section>;
}
