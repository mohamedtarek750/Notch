"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BookOpen, FileText, GraduationCap, Presentation, Upload, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { api } from "@/services/api-client";
import type { Material } from "@/services/api-types";
import type { LiveCourse } from "@/features/instructor/live/session";
import { splitMaterials } from "@/features/instructor/semester/live-model";
import { classMastery, percent, reasonLabel, riskOf, useCourseDashboard } from "@/features/instructor/live/course-dashboard";
import type { Health } from "./data";
import { useInstructor } from "./context";
import { EmptyState } from "./forms";
import { Metric, SectionTitle, useHealthLabel } from "./ui";

/** Live Progress tab: the demo's class-progress layout fed by GET /courses/{id}/dashboard. */
export function LiveCourseProgress({ course }: { course: LiveCourse }) {
  const { t, num, pick } = useInstructor();
  const label = useHealthLabel();
  const { data, error, loading } = useCourseDashboard(course.id);
  if (error) return <p role="alert" className="text-sm text-danger">{t("Class progress could not be loaded.", "تعذّر تحميل تقدم الصف.")}</p>;
  if (loading || !data) return <div className="h-64 animate-pulse rounded-xl bg-muted" aria-label={t("Loading course", "جارٍ تحميل المقرر")} />;
  const atRisk = data.at_risk.filter((s) => riskOf(s.reason_code) === "at_risk").length;
  const watch = data.at_risk.length - atRisk;
  const counts: Record<Health, number> = { "on-track": Math.max(0, data.students - data.at_risk.length), attention: watch, "at-risk": atRisk };
  const total = data.students || 1;
  return (
    <div className="space-y-7">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label={t("Students", "الطلاب")} value={num(data.students)} detail={t("Enrolled this term", "مسجلون هذا الفصل")} icon={Users} />
        <Metric label={t("Avg. mastery", "متوسط الإتقان")} value={`${num(classMastery(data))}%`} detail={t("Across course concepts", "عبر مفاهيم المقرر")} icon={GraduationCap} />
        <Metric label={t("Needs attention", "يحتاجون متابعة")} value={num(watch)} detail={t("Inactive or not started", "غير نشطين أو لم يبدؤوا")} icon={BookOpen} />
        <Metric label={t("At risk", "معرّضون للتعثر")} value={num(atRisk)} detail={t("Stuck or repeated diagnosis", "متعثرون أو تشخيص متكرر")} icon={AlertTriangle} />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-5 sm:p-6">
          <SectionTitle title={t("Class mastery by concept", "إتقان الصف حسب المفهوم")} description={t("Mean mastery across enrolled students", "متوسط الإتقان لدى الطلاب المسجلين")} />
          {!data.objectives.length && <p className="text-sm text-muted-foreground">{t("No learning path is published for this course yet.", "لا يوجد مسار تعلم منشور لهذا المقرر بعد.")}</p>}
          <div className="space-y-5">
            {data.objectives.map((o) => {
              const m = percent(o.mean_mastery);
              return (
                <div key={o.objective_id}>
                  <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{pick([o.title.en, o.title.ar])}</span>
                    <strong className="tabular-nums">{num(m)}%</strong>
                  </div>
                  <Progress value={m} tone={m >= 80 ? "success" : m < 70 ? "warning" : "brand"} aria-label={pick([o.title.en, o.title.ar])} />
                </div>
              );
            })}
          </div>
        </Card>
        <Card className="p-5 sm:p-6">
          <SectionTitle title={t("Class health", "حالة الصف")} description={t("How students are doing right now", "كيف يسير الطلاب حاليًا")} />
          <div className="space-y-4">
            {(["on-track", "attention", "at-risk"] as Health[]).map((h) => (
              <div key={h}>
                <div className="mb-2 flex justify-between text-sm"><span>{label(h)}</span><strong className="tabular-nums">{num(counts[h])}</strong></div>
                <Progress value={(counts[h] / total) * 100} tone={h === "on-track" ? "success" : h === "attention" ? "warning" : "danger"} aria-label={label(h)} />
              </div>
            ))}
          </div>
        </Card>
      </div>
      <section>
        <SectionTitle title={t("Students who need support", "طلاب يحتاجون دعمًا")} description={t("Flagged by the learning engine, with the reason.", "حددهم محرك التعلم مع السبب.")} />
        {data.at_risk.length ? (
          <Card className="divide-y">
            {data.at_risk.map((s) => (
              <div key={s.student_id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <span className="font-medium">{pick([s.name.en, s.name.ar])}</span>
                <span className="flex items-center gap-2">
                  <span className="text-muted-foreground">{t(...(reasonLabel[s.reason_code] ?? [s.reason_code, s.reason_code]))}</span>
                  <Badge tone={riskOf(s.reason_code) === "at_risk" ? "danger" : "warning"}>{label(riskOf(s.reason_code) === "at_risk" ? "at-risk" : "attention")}</Badge>
                </span>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState title={t("Everyone is on track", "الجميع على المسار")} description={t("No student is flagged right now.", "لا يوجد طالب محدد حاليًا.")} />
        )}
      </section>
    </div>
  );
}

/** All pages of GET /courses/{id}/materials. */
function useMaterials(courseId: string) {
  const [items, setItems] = useState<Material[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      const all: Material[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.materials(courseId, cursor);
        all.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      if (active) setItems(all);
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [courseId]);
  return { items, error };
}

function materialBadge(m: Material, t: (en: string, ar: string) => string): { tone: "success" | "warning" | "neutral" | "danger"; label: string } {
  if (m.status === "failed") return { tone: "danger", label: t("Failed", "فشل") };
  if (m.status === "processing") return { tone: "neutral", label: t("Processing", "قيد المعالجة") };
  if (m.status === "published") return { tone: "success", label: t("Published", "منشور") };
  if ((m.pages ?? []).some((p) => p.status === "pending")) return { tone: "warning", label: t("Needs review", "بحاجة لمراجعة") };
  return { tone: "neutral", label: t("Not published", "غير منشور") };
}

/** Live Lectures and Extra Materials from GET /materials. Semester Preparation owns uploads and review. */
export function LiveMaterialList({ course, kind }: { course: LiveCourse; kind: "lecture" | "reference" }) {
  const { t, num } = useInstructor();
  const { items, error } = useMaterials(course.id);
  const semesterHref = `/instructor/courses/${encodeURIComponent(course.id)}/semester`;
  const lecture = kind === "lecture";
  const display = splitMaterials(items ?? []);
  const list = lecture ? display.lectures : display.references;
  const Icon = lecture ? Presentation : FileText;
  const manage = <Button asChild><Link href={semesterHref}><Upload aria-hidden="true" />{lecture ? t("Upload lecture", "رفع محاضرة") : t("Upload reference", "رفع مرجع")}</Link></Button>;
  return (
    <section>
      <SectionTitle
        title={lecture ? t("Lectures", "المحاضرات") : t("Extra Materials", "مواد إضافية")}
        description={lecture
          ? t("Lecture uploads for this course. Students learn from published lectures only.", "المحاضرات المرفوعة لهذا المقرر. يتعلم الطلاب من المحاضرات المنشورة فقط.")
          : t("Reference files help find links between lecture concepts. The tutor can cite published references.", "تساعد الملفات المرجعية على العثور على الروابط بين مفاهيم المحاضرات. يمكن للمساعد الاستشهاد بالمراجع المنشورة.")}
      >
        {manage}
      </SectionTitle>
      {error && <p role="alert" className="text-sm text-danger">{t("Materials could not be loaded.", "تعذّر تحميل المواد.")}</p>}
      {!items && !error && <div className="h-32 animate-pulse rounded-xl bg-muted" />}
      <div className="mt-3 space-y-4">
        {list.map(m => {
          const badge = materialBadge(m, t);
          return (
            <Card key={m.id} className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Icon aria-hidden="true" /></span>
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-xs font-medium text-muted-foreground">
                  {lecture && m.lecture_number != null ? `${t("Lecture", "محاضرة")} ${num(m.lecture_number)} · ` : ""}{num(m.page_count ?? 0)} {t((m.page_count ?? 0) === 1 ? "page" : "pages", "صفحة")}
                </p>
                <h3 className="mt-1 text-lg font-semibold">{m.title}</h3>
              </div>
              <Badge tone={badge.tone}>{badge.label}</Badge>
              <Button asChild variant="outline" size="sm"><Link href={semesterHref}>{t("Manage", "إدارة")}</Link></Button>
            </Card>
          );
        })}
      </div>
      {items && !list.length && (
        <EmptyState
          title={lecture ? t("No lectures yet", "لا توجد محاضرات بعد") : t("No extra materials yet", "لا توجد مواد إضافية بعد")}
          description={t("Upload the first one to start building this course.", "ارفع أولها لتبدأ بناء المقرر.")}
          action={manage}
        />
      )}
    </section>
  );
}

/** Live tabs with no instructor endpoint yet: the original heading and an empty state, never demo data. */
export function LiveNoEndpoint({ title, empty }: { title: string; empty: string }) {
  return (
    <section>
      <SectionTitle title={title} />
      <div className="rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">{empty}</div>
    </section>
  );
}
