"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useOnline } from "@/features/instructor/approvals/knowledge-graph/use-online";
import { useRequiredLive } from "@/features/instructor/live/session";
import { boundedPage, materialSourceUrl } from "@/features/instructor/materials/page-review-navigation";
import { useInstructor } from "@/features/instructor/portal/context";
import { EmptyState } from "@/features/instructor/portal/forms";
import { cn } from "@/lib/utils";
import { ApiError, api } from "@/services/api-client";
import type { LectureConcept, LectureMaterial } from "@/services/api-types";
import { FileBadge } from "./live-materials";
import { ConfidenceActions, ConfidenceBadge, ConfidenceScore } from "./live-confidence";
import { LecturePdf } from "./lecture-pdf";
import { errorText, failureText, fileState } from "./live-model";

const zooms = [75, 100, 125, 150];

export function LiveLectureDetail({ lectureId }: { lectureId: string }) {
  const { course: selected, courses } = useRequiredLive();
  const params = useSearchParams();
  const courseId = params.get("course");
  const course = courseId ? courses.find(c => c.id === courseId) : selected;
  return course
    ? <LectureContent key={`${course.id}:${lectureId}`} courseId={course.id} lectureId={lectureId} />
    : <LectureUnavailable back="/instructor/semester" />;
}

function LectureContent({ courseId, lectureId }: { courseId: string; lectureId: string }) {
  const { t } = useInstructor();
  const online = useOnline();
  const [data, setData] = useState<LectureMaterial>();
  const [error, setError] = useState<unknown>();
  const [revision, reload] = useState(0);
  const back = `/instructor/courses/${encodeURIComponent(courseId)}/semester`;
  useEffect(() => {
    let active = true;
    let timer: number;
    const load = async () => {
      try {
        const result = await api.lectureMaterial(courseId, lectureId);
        if (!active) return;
        setData(result);
        setError(undefined);
        if (online && (result.material.status === "processing" || result.concepts.some(c => c.status === "scoring"))) {
          timer = window.setTimeout(load, 4000);
        }
      } catch (cause) {
        if (active) setError(cause);
      }
    };
    if (online) void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [courseId, lectureId, online, revision]);

  if (error instanceof ApiError && error.status === 404) return <LectureUnavailable back={back} />;
  if (error) {
    const reason = errorText(error);
    return <EmptyState title={t("Could not load the lecture", "تعذّر تحميل المحاضرة")} description={t(reason.en, reason.ar)}
      action={<Button variant="outline" onClick={() => reload(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button>} />;
  }
  if (!online && !data) return <p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">{t("Reconnect to open the lecture.", "أعد الاتصال لفتح المحاضرة.")}</p>;
  if (!data) return <Skeleton className="h-96" aria-label={t("Loading lecture", "جارٍ تحميل المحاضرة")} />;
  return <LectureReader data={data} courseId={courseId} lectureId={lectureId} back={back} online={online} onChanged={() => reload(n => n + 1)} />;
}

function LectureUnavailable({ back }: { back: string }) {
  const { t } = useInstructor();
  return <EmptyState title={t("Lecture not found", "المحاضرة غير موجودة")}
    description={t("This lecture is unavailable for the selected course.", "هذه المحاضرة غير متاحة للمقرر المحدد.")}
    action={<Button asChild><Link href={back}>{t("Back to Semester Preparation", "العودة إلى تحضير الفصل")}</Link></Button>} />;
}

function LectureReader({ data, courseId, lectureId, back, online, onChanged }: {
  data: LectureMaterial; courseId: string; lectureId: string; back: string; online: boolean; onChanged: () => void;
}) {
  const { t, num } = useInstructor();
  const router = useRouter();
  const params = useSearchParams();
  const [zoom, setZoom] = useState(100);
  const activePage = useRef<HTMLButtonElement>(null);
  const { material, concepts, extraction_complete } = data;
  const waiting = concepts.filter(concept => concept.status === "needs_approval").length;
  const markedPages = new Set(concepts.flatMap(concept => concept.pages));
  const pageCount = Math.max(material.page_count ?? 0, ...(material.pages ?? []).map(p => p.page), ...markedPages);
  const requestedPage = Number(params.get("slide"));
  const page = boundedPage(Number.isSafeInteger(requestedPage) ? requestedPage : 1, Math.max(1, pageCount));
  const focus = params.get("concept");
  const file = fileState(material);
  const lectureLabel = material.lecture_number == null ? t("Lecture", "محاضرة") : t(`Lecture ${num(material.lecture_number)}`, `المحاضرة ${num(material.lecture_number)}`);

  useEffect(() => {
    activePage.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [page]);

  const pageHref = (next: number, concept = focus) => {
    const query = new URLSearchParams({ course: courseId, slide: String(boundedPage(next, Math.max(1, pageCount))) });
    if (concept) query.set("concept", concept);
    return `/instructor/semester/lectures/${encodeURIComponent(lectureId)}?${query}`;
  };
  const go = (next: number) => router.replace(pageHref(next), { scroll: false });
  const sourceUrl = materialSourceUrl(courseId, material.id);
  const pdfReady = material.source?.available === true;
  const failed = file === "failed" && failureText(material.error_code);

  return (
    <div className="space-y-6 animate-fade-in">
      <Link href={back} className="inline-block text-sm font-medium text-muted-foreground hover:text-primary">
        {t("Semester Preparation", "تحضير الفصل")} / <span className="text-foreground">{lectureLabel}</span>
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{lectureLabel}</p>
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl" dir="auto">{material.title}</h1>
          {material.file_name && <p className="mt-1 break-all text-sm text-muted-foreground" dir="auto">{material.file_name}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FileBadge material={material} />
          <Badge tone="outline">{num(concepts.length)} {t(concepts.length === 1 ? "concept" : "concepts", "مفاهيم")}</Badge>
          {waiting > 0 && <Badge tone="warning">{num(waiting)} {t("awaiting approval", "بانتظار الاعتماد")}</Badge>}
        </div>
      </header>

      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="min-w-0 overflow-hidden">
          {pageCount > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 p-3">
            <div className="flex items-center gap-1">
              <Button size="icon-sm" variant="outline" onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t("Previous page", "الصفحة السابقة")}><ChevronLeft className="rtl:-scale-x-100" aria-hidden="true" /></Button>
              <span className="min-w-28 text-center text-sm font-medium tabular-nums" aria-live="polite">{t(`Page ${num(page)} of ${num(pageCount)}`, `الصفحة ${num(page)} من ${num(pageCount)}`)}</span>
              <Button size="icon-sm" variant="outline" onClick={() => go(page + 1)} disabled={page >= pageCount} aria-label={t("Next page", "الصفحة التالية")}><ChevronRight className="rtl:-scale-x-100" aria-hidden="true" /></Button>
            </div>
            <div className="flex items-center gap-1">
              <Button size="icon-sm" variant="outline" onClick={() => setZoom(zooms[zooms.indexOf(zoom) - 1])} disabled={!pdfReady || zoom === zooms[0]} aria-label={t("Zoom out", "تصغير")}><ZoomOut aria-hidden="true" /></Button>
              <span className="w-12 text-center text-sm tabular-nums">{num(zoom)}%</span>
              <Button size="icon-sm" variant="outline" onClick={() => setZoom(zooms[zooms.indexOf(zoom) + 1])} disabled={!pdfReady || zoom === zooms[zooms.length - 1]} aria-label={t("Zoom in", "تكبير")}><ZoomIn aria-hidden="true" /></Button>
            </div>
          </div>}
          <div className="bg-muted/30 p-4">
            {file === "processing" || failed || !material.source ? (
              <p role="status" className="grid min-h-44 place-items-center rounded-lg border p-5 text-center text-sm text-muted-foreground">
                {failed ? t(failed.en, failed.ar) : file === "processing" ? t("The lecture PDF will appear after processing.", "سيظهر ملف PDF للمحاضرة بعد المعالجة.")
                  : t("Only course reviewers can open the original PDF.", "يمكن لمراجعي المقرر فقط فتح ملف PDF الأصلي.")}
              </p>
            ) : <LecturePdf url={sourceUrl} page={page} zoom={zoom} source={material.source} online={online} />}
          </div>
          {pageCount > 0 && <div className="flex min-w-0 gap-1.5 overflow-x-auto border-t p-3" role="group" aria-label={t("PDF pages", "صفحات PDF")}>
            {Array.from({ length: pageCount }, (_, index) => index + 1).map(n => (
              <button key={n} type="button" ref={page === n ? activePage : undefined} onClick={() => go(n)}
                aria-label={markedPages.has(n) ? t(`Go to page ${num(n)}, has concepts`, `انتقل إلى الصفحة ${num(n)}، تحتوي على مفاهيم`)
                  : t(`Go to page ${num(n)}`, `انتقل إلى الصفحة ${num(n)}`)}
                aria-current={page === n ? "page" : undefined}
                className={cn("relative grid size-9 shrink-0 place-items-center rounded-md border text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  n === page ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                {num(n)}
                {markedPages.has(n) && <span className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-warning" aria-hidden="true" />}
              </button>
            ))}
          </div>}
        </Card>

        <section aria-labelledby="lecture-concepts" className="min-w-0 space-y-3">
          <h2 id="lecture-concepts" className="mb-5 text-lg font-semibold">{t("Extracted concepts", "المفاهيم المستخرجة")}</h2>
          {data.publish_error && <p role="alert" className="text-sm text-danger">{data.publish_error}</p>}
          {concepts.map(concept => <ConceptCard key={concept.id} concept={concept} selected={concept.id === focus}
            pageHref={n => pageHref(n, concept.id)} courseId={courseId} online={online} onChanged={onChanged} />)}
          {!concepts.length && <EmptyState
            title={extraction_complete ? t("No concepts found", "لم يُعثر على مفاهيم") : t("No extracted concepts yet", "لا توجد مفاهيم مستخرجة بعد")}
            description={extraction_complete
              ? t("The extraction found no concepts citing pages of this lecture.", "لم يعثر الاستخراج على مفاهيم تستند إلى صفحات هذه المحاضرة.")
              : t("Concepts appear here when their source pages are available after extraction.", "تظهر المفاهيم هنا عند توفر صفحات مصادرها بعد الاستخراج.")} />}
        </section>
      </div>
    </div>
  );
}

function ConceptCard({ concept, selected, pageHref, courseId, online, onChanged }: {
  concept: LectureConcept; selected: boolean; pageHref: (page: number) => string;
  courseId: string; online: boolean; onChanged: () => void;
}) {
  const { t, num, language } = useInstructor();
  const sources = concept.pages.map(n => (
    <Link key={n} href={pageHref(n)} replace scroll={false} className="w-fit rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-ring">
      {t(`Page ${num(n)}`, `الصفحة ${num(n)}`)}
    </Link>
  ));
  return (
    <Card className={cn("space-y-2 p-4", selected && "border-primary ring-1 ring-primary")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">
          <h3 className="font-semibold" lang="en" dir="ltr">{concept.label.en}</h3>
          <p className="mt-0.5 w-fit text-sm text-muted-foreground" lang="ar" dir="rtl">{concept.label.ar}</p>
        </div>
        <ConfidenceBadge status={concept.status} />
      </div>
      <ConfidenceScore concept={concept} />
      <div className="flex flex-wrap gap-x-4 gap-y-1">{sources}</div>
      <div className="flex flex-wrap items-start gap-2">
      <Dialog.Root>
        <Dialog.Trigger asChild><Button variant="outline" size="sm">{t("Details", "التفاصيل")}</Button></Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content dir={language === "ar" ? "rtl" : "ltr"}
            className="fixed inset-y-0 end-0 z-50 w-full max-w-lg space-y-4 overflow-y-auto border-s bg-card p-6 shadow-raised sm:p-8">
            <Dialog.Close asChild><Button variant="ghost" size="icon" className="absolute end-3 top-3" aria-label={t("Close", "إغلاق")}><X aria-hidden="true" /></Button></Dialog.Close>
            <Dialog.Title className="pe-8 text-xl font-semibold" lang="en" dir="auto">{concept.label.en}</Dialog.Title>
            <Dialog.Description lang="ar" dir="rtl" className="w-fit text-muted-foreground">{concept.label.ar}</Dialog.Description>
            {concept.summary && <div className="space-y-2 text-sm text-muted-foreground">
              <p lang="en" dir="ltr">{concept.summary.en}</p>
              <p lang="ar" dir="rtl">{concept.summary.ar}</p>
            </div>}
            <h3 className="text-sm font-semibold">{t("Source pages", "صفحات المصدر")}</h3>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {sources.map(link => <Dialog.Close asChild key={link.key}>{link}</Dialog.Close>)}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <ConfidenceActions courseId={courseId} concept={concept} online={online} onChanged={onChanged} />
      </div>
    </Card>
  );
}
