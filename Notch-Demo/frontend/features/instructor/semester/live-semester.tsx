"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, GitBranch, RotateCcw, WifiOff } from "lucide-react";
import { Tabs } from "radix-ui";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api } from "@/services/api-client";
import type { Material } from "@/services/api-types";
import { useInstructor } from "@/features/instructor/portal/context";
import { PageTitle, SectionTitle } from "@/features/instructor/portal/ui";
import { useRequiredLive, type LiveCourse } from "@/features/instructor/live/session";
import { DataChip, LiveCoursePicker } from "@/features/instructor/live/topbar";
import { PublishedKnowledgeTree } from "@/features/instructor/approvals/published-knowledge";
import { indexEvidencePages, type EvidencePages } from "@/features/instructor/approvals/knowledge-graph/evidence";
import { useOnline } from "@/features/instructor/approvals/knowledge-graph/use-online";
import { CourseKnowledgeMap } from "@/features/knowledge-model/course-map";
import type { ConfidenceConcept } from "@/services/api-types";
import { errorText, fileState, lectureProcess, loadSemester, materialKey, pendingPages, splitMaterials, type Copy, type LectureProcess } from "./live-model";
import { LabApprovals } from "./lab-approvals";
import { LiveExtraction } from "./live-extraction";
import { LiveMaterials } from "./live-materials";
import { ConceptConfidenceReview, useCourseConfidence } from "./live-confidence";

function useCopy() {
  const { t, num, language } = useInstructor();
  return { t, num, language, say: (copy: Copy) => t(copy.en, copy.ar) };
}

/** Semester Preparation in live mode (D46): one course, saved lectures and references, real builds and proposal review. */
export function LiveSemesterPrep({ courseId }: { courseId?: string } = {}) {
  const { t } = useInstructor();
  const { course: selectedCourse, courses } = useRequiredLive();
  const course = courseId ? courses.find((item) => item.id === courseId) : selectedCourse;
  return (
    <div className="space-y-8 animate-fade-in">
      <PageTitle
        eyebrow={t("SEMESTER PREPARATION", "تحضير الفصل الدراسي")}
        title={t("Prepare your course.", "حضّر مقررك.")}
        description={t(
          "Upload lectures and references, number your lectures, run the concept extraction and review what it found. Everything here is saved for the selected course.",
          "ارفع المحاضرات والمراجع، ورقّم محاضراتك، وشغّل استخراج المفاهيم ثم راجع النتائج. يُحفظ كل ما هنا للمقرر المحدد.",
        )}
      />
      {!courseId && <Card className="grid gap-3 p-5 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
        <label className="block text-sm font-medium">
          {t("Course", "المقرر")}
          <LiveCoursePicker className="mt-1.5 h-10 w-full" />
        </label>
        <p className="text-xs text-muted-foreground">
          {t("Work is saved per course. Terms in the degree study map are not calendar semesters, so there is no semester to choose.", "يُحفظ العمل لكل مقرر. الفصول في الخطة الدراسية ليست فصولًا تقويمية، لذا لا يوجد فصل دراسي للاختيار.")}
        </p>
      </Card>}
      {course ? <SemesterContent key={course.id} course={course} /> : <EmptyState icon={FileText} title={t("No course assigned", "لا يوجد مقرر مسند")} description={t("An administrator assigns the courses you teach.", "يسند المسؤول المقررات التي تدرّسها.")} />}
    </div>
  );
}

function SemesterContent({ course }: { course: LiveCourse }) {
  const { t, num, say, language } = useCopy();
  const online = useOnline();
  const confidence = useCourseConfidence(course.id, online && course.can_review);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [step, setStep] = useState("materials");
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const value = await loadSemester(api, course.id, false);
      if (request !== latestLoad.current) return;
      setMaterials(value.materials);
      setError(null);
    } catch (cause) {
      if (request === latestLoad.current) setError(cause);
    } finally {
      if (request === latestLoad.current) setLoading(false);
    }
  }, [course.id]);
  const refreshConfidence = confidence.refresh;
  const afterExtraction = useCallback(async () => {
    await Promise.all([load(), refreshConfidence()]);
  }, [load, refreshConfidence]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    return () => { window.clearTimeout(first); latestLoad.current += 1; };
  }, [load]);
  // Imports run in the engine; the list is the only source of upload and processing state.
  const processing = materials.some(m => fileState(m) === "processing");
  useEffect(() => {
    if (!processing || !online) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [processing, online, load]);

  const { lectures, references } = useMemo(() => splitMaterials(materials), [materials]);
  const evidencePages = useMemo(() => indexEvidencePages(course.id, materials), [course.id, materials]);
  const done = (message: string) => { setNotice(message); void load(); };
  const addUpload = (material: Material) => {
    ++latestLoad.current;
    setMaterials(current => {
      const key = materialKey(material);
      if (current.some(item => materialKey(item) === key && fileState(item) !== "processing")) return current;
      return [material, ...current.filter(item => materialKey(item) !== key)];
    });
  };

  if (loading) return <div role="status" aria-label={t("Loading course materials", "جارٍ تحميل مواد المقرر")} className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;

  return (
    <div className="space-y-8">
      {!online && <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-ink"><WifiOff className="size-4" aria-hidden="true" />{t("You are offline. Changes cannot be saved until the connection returns.", "أنت غير متصل. لا يمكن حفظ التغييرات حتى يعود الاتصال.")}</p>}
      {!!error && <ErrorState title={t("Course materials could not be loaded", "تعذّر تحميل مواد المقرر")} description={say(errorText(error))}
        action={<Button size="sm" variant="outline" onClick={() => void load()}><RotateCcw aria-hidden="true" />{t("Retry", "إعادة المحاولة")}</Button>} />}
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-success">{notice}</p>

      <div className="mb-2"><DataChip kind="real" /></div>

      <Tabs.Root value={step} onValueChange={setStep} dir={language === "ar" ? "rtl" : "ltr"} className="space-y-6">
        <Tabs.List aria-label={t("Semester preparation steps", "خطوات تحضير الفصل الدراسي")} className="grid gap-1 rounded-xl border bg-muted/30 p-1 sm:grid-cols-2">
          <Tabs.Trigger value="materials" className={stepTabClass}><FileText className="size-4" aria-hidden="true" />{t("Course Materials", "مواد المقرر")}</Tabs.Trigger>
          {course.can_review && <Tabs.Trigger value="concepts" className={stepTabClass}><GitBranch className="size-4" aria-hidden="true" />{t("Concept Management", "إدارة المفاهيم")}</Tabs.Trigger>}
        </Tabs.List>
        <Tabs.Content value="materials" forceMount hidden={step !== "materials"} className="space-y-8">
          <LiveMaterials course={course} lectures={lectures} references={references} duplicates={materials.filter(m => m.duplicate_of)}
            online={online} onUploaded={addUpload} onChanged={done} onRefresh={() => void load()} />
          {course.can_review && <LiveExtraction courseId={course.id} materials={materials} online={online} onComplete={afterExtraction} confidence={confidence} />}
          <LectureCards courseId={course.id} lectures={lectures} />
        </Tabs.Content>
        {course.can_review && <Tabs.Content value="concepts" forceMount hidden={step !== "concepts"} className="space-y-6">
          <ConceptConfidenceReview courseId={course.id} overview={confidence.overview} error={confidence.error} online={online} onChanged={afterExtraction} />
          <KnowledgeModel course={course} lectures={lectures} confidence={confidence.overview?.concepts} evidencePages={evidencePages} />
        </Tabs.Content>}
      </Tabs.Root>
    </div>
  );
}

const stepTabClass = "inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-start text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs";

const PROCESS_TONE: Record<LectureProcess, "progress" | "danger" | "warning" | "brand" | "success"> = { processing: "progress", failed: "danger", "needs-review": "warning", reviewed: "brand", published: "success" };

export function ProcessBadge({ m }: { m: Material }) {
  const { t } = useInstructor();
  const state = lectureProcess(m);
  const label = { processing: t("Processing", "قيد المعالجة"), failed: t("Failed", "تعذّرت المعالجة"), "needs-review": t("Pages to review", "صفحات للمراجعة"), reviewed: t("Reviewed, not published", "تمت المراجعة ولم تُنشر"), published: t("Published", "منشورة") }[state];
  return <Badge tone={PROCESS_TONE[state]}>{label}</Badge>;
}

function LectureCards({ courseId, lectures }: { courseId: string; lectures: Material[] }) {
  const { t, num } = useInstructor();
  return (
    <section aria-labelledby="lectures-h">
      <SectionTitle title={t("Lectures", "المحاضرات")} description={t("Open a lecture to read its PDF and see the source pages for its concepts.", "افتح محاضرة لقراءة ملف PDF وصفحات مصادر مفاهيمها.")}>
        <DataChip kind="real" />
      </SectionTitle>
      <h2 id="lectures-h" className="sr-only">{t("Lectures", "المحاضرات")}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {lectures.map(l => (
          <Link key={materialKey(l)} href={`/instructor/semester/lectures/${encodeURIComponent(l.id)}?${new URLSearchParams({ course: courseId })}`} className="group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full p-5 transition-colors group-hover:border-primary/50">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">{l.lecture_number != null ? t(`Lecture ${num(l.lecture_number)}`, `المحاضرة ${num(l.lecture_number)}`) : t("Not numbered", "بلا رقم")}</span>
                <ProcessBadge m={l} />
              </div>
              <h3 className="font-semibold group-hover:text-primary">{l.title}</h3>
              <div className="mt-4 flex gap-6 border-t pt-3 text-sm">
                <span><strong className="tabular-nums">{num(l.page_count ?? 0)}</strong> <span className="text-muted-foreground">{t("pages", "صفحات")}</span></span>
                <span><strong className={cn("tabular-nums", pendingPages(l) && "text-warning")}>{num(pendingPages(l))}</strong> <span className="text-muted-foreground">{t("to review", "للمراجعة")}</span></span>
              </div>
            </Card>
          </Link>
        ))}
      </div>
      {!lectures.length && <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">{t("Uploaded lectures appear here as clickable cards.", "تظهر المحاضرات المرفوعة هنا كبطاقات قابلة للنقر.")}</p>}
    </section>
  );
}

function KnowledgeModel({ course, lectures, confidence, evidencePages }: { course: LiveCourse; lectures: Material[]; confidence?: ConfidenceConcept[]; evidencePages: EvidencePages }) {
  const { t, language } = useCopy();
  const { courses } = useRequiredLive();
  const [view, setView] = useState("model");

  return (
    <section>
      <SectionTitle title={t("Knowledge Model", "نموذج المعرفة")} description={t(course.title.en, course.title.ar)} />
      <Tabs.Root value={view} onValueChange={setView} dir={language === "ar" ? "rtl" : "ltr"} className="space-y-4">
        <Tabs.List aria-label={t("Knowledge Model sections", "أقسام نموذج المعرفة")} className="inline-flex flex-wrap gap-1 rounded-xl border bg-muted/30 p-1">
          <Tabs.Trigger value="model" className={stepTabClass}>{t("Knowledge map", "خريطة المعرفة")}</Tabs.Trigger>
          <Tabs.Trigger value="published" className={stepTabClass}>{t("Published tree", "الشجرة المنشورة")}</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="model">
          <CourseKnowledgeMap course={course} lectures={lectures} confidence={confidence} courses={courses} lang={language === "ar" ? "ar" : "en"} />
        </Tabs.Content>
        <Tabs.Content value="published" className="space-y-6">
          <PublishedKnowledgeTree course={course} evidencePages={evidencePages} />
          <LabApprovals courseId={course.id} language={language === "ar" ? "ar" : "en"} t={t} />
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}
