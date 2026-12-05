"use client";
import { useStudent } from "@/features/student/portal/context";
import { PageTitle } from "@/features/student/portal/ui";

/** Demo mode has no assigned curriculum; the roadmap never shows invented academic data. */
export function RoadmapDemoNotice() {
  const { t } = useStudent();
  return (
    <div className="animate-fade-in">
      <PageTitle
        eyebrow={t("ACADEMIC JOURNEY", "رحلتك الأكاديمية")}
        title={t("Your Roadmap", "خريطتك الأكاديمية")}
        description={t("Explore how your academic journey and knowledge connect.", "استكشف كيف ترتبط رحلتك الأكاديمية بمعرفتك.")}
      />
      <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
        {t("The roadmap shows your official published curriculum, so it is available only when the portal is connected to the platform (live mode).", "تعرض الخريطة خطتك الرسمية المنشورة، لذا لا تتوفر إلا عند اتصال البوابة بالمنصة (الوضع الحي).")}
      </p>
    </div>
  );
}
