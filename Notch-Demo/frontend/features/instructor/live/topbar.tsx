"use client";

import { Database, FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountMenu } from "@/features/auth/account-menu";
import { NativeSelect } from "@/features/instructor/portal/forms";
import { useInstructor } from "@/features/instructor/portal/context";
import { useRequiredLive } from "./session";

/** Course picker for every live screen (courses the signed-in instructor teaches). */
export function LiveCoursePicker({ className }: { className?: string }) {
  const { t, language } = useInstructor();
  const { courses, course, setCourseId } = useRequiredLive();
  if (!courses.length) return <span className="text-sm text-muted-foreground">{t("No courses assigned", "لا توجد مقررات مسندة")}</span>;
  return <NativeSelect aria-label={t("Course", "المقرر")} className={className ?? "h-10 w-56"} value={course?.id ?? ""} onChange={e => setCourseId(e.target.value)}>
    {courses.map(c => <option key={c.id} value={c.id}>{c.code} · {c.title[language]}</option>)}
  </NativeSelect>;
}

export function LiveTopbarExtras() {
  const { language } = useInstructor();
  const { me, signOut } = useRequiredLive();
  return <>
    <LiveCoursePicker className="hidden h-10 w-56 md:block" />
    <AccountMenu name={me.name[language]} language={language === "ar" ? "ar" : "en"} signOut={signOut}>
      <div className="px-3 py-2 md:hidden"><LiveCoursePicker className="h-10 w-full" /></div>
    </AccountMenu>
  </>;
}

/** Page-level marker: "Real data" when the screen reads the Notch backend, "Simulated" when it shows sample data. */
export function DataBanner({ kind }: { kind: "real" | "simulated" }) {
  const { t } = useInstructor();
  const real = kind === "real";
  return <div role="note" data-testid={real ? "real-data-badge" : "simulated-badge"} className={cn("mb-6 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm", real ? "border-success/30 bg-success-soft text-success-ink" : "border-ai/25 bg-ai-soft text-ai-ink")}>
    <DataChip kind={kind} />
    <span>{real
      ? t("This screen shows data from the Notch backend. Changes are saved.", "تعرض هذه الشاشة بيانات من خادم نوتش. تُحفظ التغييرات.")
      : t("This screen uses sample data. Nothing here is read from or saved to the Notch backend yet.", "تستخدم هذه الشاشة بيانات تجريبية. لا شيء هنا يُقرأ من خادم نوتش أو يُحفظ فيه بعد.")}</span>
  </div>;
}

/** Section-level marker for screens that mix real and sample parts. */
export function DataChip({ kind }: { kind: "real" | "simulated" }) {
  const { t } = useInstructor();
  return kind === "real"
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-success px-2.5 py-0.5 text-xs font-semibold text-white"><Database className="size-3" aria-hidden="true" />{t("Real data", "بيانات حقيقية")}</span>
    : <span className="inline-flex items-center gap-1.5 rounded-full bg-ai px-2.5 py-0.5 text-xs font-semibold text-white"><FlaskConical className="size-3" aria-hidden="true" />{t("Simulated", "محاكاة")}</span>;
}
