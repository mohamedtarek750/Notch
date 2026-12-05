"use client";

import { ApiError } from "@/services/api-client";
import type { TutorStyle } from "@/services/api-types";
import { STYLE, STYLES, UI, type Pair } from "./strings";

type Translate = (en: string, ar: string) => string;

export function tutorFailure(e: unknown, t: Translate): string {
  if (e instanceof ApiError) {
    if (e.code === "consent_required") return tutorConsent(t);
    if (e.status === 423 || e.code === "exam_protected") return t("The tutor is paused during a protected exam.", "المدرّس الذكي متوقف أثناء الاختبار المحمي.");
    if (e.code === "budget_exceeded") return tutorBudget(t);
    if (e.status === 429) return t("Too many questions. Wait a moment and try again.", "أسئلة كثيرة. انتظر قليلاً وحاول مجدداً.");
    if (e.status === 502 || e.status === 503) return t("The tutor is unavailable right now. Please retry.", "المدرّس غير متاح حالياً. حاول مجدداً.");
    if (e.status === 401) return t("Your session has expired. Sign in to continue.", "انتهت جلستك. سجل الدخول للمتابعة.");
    return e.message;
  }
  return t("The request could not be completed. Check your connection and retry.", "تعذر إكمال الطلب. تحقق من اتصالك وحاول مجدداً.");
}

export const tutorConsent = (t: Translate) =>
  t("Active course consent is required to use the tutor. Give it on the Consent & Privacy page.", "يلزم وجود موافقة سارية لهذا المقرر لاستخدام المدرّس. يمكنك إعطاؤها من صفحة الموافقة والخصوصية.");

export const tutorBudget = (t: Translate) => t("The daily tutor budget is used up. Try again tomorrow.", "استُهلكت ميزانية المدرّس اليومية. حاول غداً.");

/** Explanation style picker shared by the learning page and the tutor screen. */
export function StylePicker({ id, value, onChange, tp, disabled }: { id: string; value: TutorStyle; onChange: (style: TutorStyle) => void; tp: (pair: Pair) => string; disabled?: boolean }) {
  return <div className="space-y-1">
    <label htmlFor={id} className="block text-base font-medium">{tp(UI.explanationStyle)}</label>
    <select id={id} disabled={disabled} className="min-h-11 rounded-lg border bg-background px-3" value={value} onChange={e => onChange(e.target.value as TutorStyle)}>
      {STYLES.map(style => <option key={style} value={style}>{tp(STYLE[style])}</option>)}
    </select>
  </div>;
}
