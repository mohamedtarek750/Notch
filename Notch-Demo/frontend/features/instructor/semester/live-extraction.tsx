"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useInstructor } from "@/features/instructor/portal/context";
import { SectionTitle } from "@/features/instructor/portal/ui";
import { DataChip } from "@/features/instructor/live/topbar";
import { api } from "@/services/api-client";
import type { BuildHistory, JobStatus, KnowledgeBuild, Material } from "@/services/api-types";
import { buildDocumentIds, errorText, fileState, isReference, SOURCE_ROLES, type Copy } from "./live-model";
import { ConfidenceThreshold, type useCourseConfidence } from "./live-confidence";

const active = (status?: JobStatus) => status === "queued" || status === "processing";
const statusCopy: Record<JobStatus, [string, string]> = {
  queued: ["Queued", "في الانتظار"],
  processing: ["Processing", "قيد المعالجة"],
  completed: ["Complete", "اكتمل"],
  failed: ["Failed", "فشل"],
  cancelled: ["Cancelled", "أُلغي"],
};
const statusTone = { queued: "progress", processing: "progress", completed: "success", failed: "danger", cancelled: "neutral" } as const;
const linkReasons = {
  no_concepts: ["The extraction found no concepts to link.", "لم يعثر الاستخراج على مفاهيم لربطها."],
  no_matching_reference: ["No reference passage matched the lecture concepts.", "لم يطابق أي مقطع مرجعي مفاهيم المحاضرات."],
  partial_link_extraction: ["Part of link extraction did not complete. The build returned no links.", "لم يكتمل جزء من استخراج الروابط. لم يُرجع البناء أي روابط."],
  no_supported_links: ["The source evidence did not support any links between the extracted concepts.", "لم تدعم الأدلة المصدرية أي روابط بين المفاهيم المستخرجة."],
} as const;
const failureReasons: Record<string, Copy> = {
  insufficient_evidence: { en: "There is not enough approved source evidence.", ar: "لا توجد أدلة مصدرية معتمدة كافية." },
  evidence_missing: { en: "There is not enough approved source evidence.", ar: "لا توجد أدلة مصدرية معتمدة كافية." },
  version_changed: { en: "The file was replaced during extraction.", ar: "استُبدل الملف أثناء الاستخراج." },
  rate_limited: { en: "The extraction reached its model usage limit.", ar: "بلغ الاستخراج حد استخدام النموذج." },
  budget_exceeded: { en: "The extraction reached its model usage limit.", ar: "بلغ الاستخراج حد استخدام النموذج." },
  provider_busy: { en: "The model is temporarily unavailable.", ar: "النموذج غير متاح مؤقتًا." },
  provider_unavailable: { en: "The model is temporarily unavailable.", ar: "النموذج غير متاح مؤقتًا." },
  invalid_output: { en: "The model returned an invalid result.", ar: "أعاد النموذج نتيجة غير صالحة." },
};

function currentExtraction(history: BuildHistory | null) {
  const items = history?.items ?? [];
  const latest = items[0];
  const running = items.find(item => active(item.status));
  const request = history?.request;
  const requested = items.find(item => item.id === request?.result?.build_job_id);
  const currentRequest = request && (!latest || requested?.id === latest.id ||
    Date.parse(request.created_at ?? "") >= Date.parse(latest.created_at)) ? request : null;
  // A submitted request can be queued before the engine writes the document list.
  const handoff = !running && currentRequest && !requested ? currentRequest : null;
  const build = handoff ? undefined : running ?? (currentRequest ? requested ?? latest : latest);
  return { build, handoff, reused: !!build && build.id === requested?.id && currentRequest?.result?.reused === true };
}

export function LiveExtraction({ courseId, materials, online, onComplete, confidence }: {
  courseId: string;
  materials: Material[];
  online: boolean;
  onComplete: () => Promise<void>;
  confidence: ReturnType<typeof useCourseConfidence>;
}) {
  const { t, language } = useInstructor();
  const [history, setHistory] = useState<BuildHistory | null>(null);
  const [historyError, setHistoryError] = useState<Copy>();
  const [startError, setStartError] = useState<Copy>();
  const [submitting, setSubmitting] = useState(false);
  const lastRead = useRef(0);
  const lastComplete = useRef<string>(null);

  const refresh = useCallback(async () => {
    const read = ++lastRead.current;
    try {
      const result = await api.builds(courseId);
      if (read !== lastRead.current) return;
      setHistory(result);
      setHistoryError(undefined);
    } catch (error) {
      if (read === lastRead.current) setHistoryError(errorText(error));
    }
  }, [courseId]);
  useEffect(() => {
    const first = online ? window.setTimeout(() => void refresh(), 0) : undefined;
    return () => { window.clearTimeout(first); ++lastRead.current; };
  }, [online, refresh]);

  const { build, handoff, reused } = currentExtraction(history);
  const status = build?.status ?? handoff?.status;
  const monitoring = active(status) || !!historyError;
  useEffect(() => {
    if (!online || !monitoring) return;
    let stopped = false;
    let timer: number;
    const schedule = () => {
      if (!stopped) timer = window.setTimeout(() => { void refresh().then(schedule); }, 4000);
    };
    schedule();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [monitoring, online, refresh]);

  const completedId = build?.status === "completed" ? build.id : null;
  useEffect(() => {
    if (!completedId || lastComplete.current === completedId) return;
    lastComplete.current = completedId;
    void onComplete();
  }, [completedId, onComplete]);

  const eligible = buildDocumentIds(materials);
  const hasLecture = materials.some(m => !isReference(m) && eligible.includes(m.id));
  const hasPublishedReference = materials.some(m => isReference(m) && m.current_version !== false && fileState(m) === "published");
  const importing = materials.some(m => fileState(m) === "processing");
  const busy = submitting || active(status);
  const canStart = online && !!history && !historyError && hasLecture && !busy;
  const handoffError = handoff && (handoff.status === "failed" || handoff.status === "completed");

  async function run() {
    if (!canStart) return;
    setSubmitting(true);
    setStartError(undefined);
    try {
      await api.createBuild(courseId, { document_ids: eligible, locale: language });
    } catch (error) {
      setStartError(errorText(error));
    } finally {
      await refresh();
      setSubmitting(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6" aria-live="polite">
      <SectionTitle title={t("Concept extraction", "استخراج المفاهيم")} description={t(SOURCE_ROLES.en, SOURCE_ROLES.ar)}>
        <div className="flex flex-wrap items-center gap-2">
          <DataChip kind="real" />
          <Button onClick={() => void run()} disabled={!canStart}>
            {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
            {busy ? t("Extracting…", "جارٍ الاستخراج…") : t("Start Concept Extraction", "بدء استخراج المفاهيم")}
          </Button>
        </div>
      </SectionTitle>
      {!hasPublishedReference && <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-ink">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t("This course has no published reference. Publish a reference to give extraction a source for links between concepts.", "لا يوجد مرجع منشور لهذا المقرر. انشر مرجعًا لتوفير مصدر للعثور على الروابط بين المفاهيم.")}
      </p>}
      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {status ? <Badge tone={statusTone[status]}>{t(...statusCopy[status])}</Badge>
              : <Badge tone={history ? "neutral" : "progress"}>{history ? t("Not started", "لم يبدأ") : t("Checking status", "جارٍ التحقق من الحالة")}</Badge>}
            {handoff && active(handoff.status) && <span className="text-muted-foreground">{t("Waiting for the engine to prepare the document list.", "في انتظار تجهيز قائمة المستندات في المحرك.")}</span>}
            {reused && status === "completed" && <span>{t("Nothing changed since the last extraction.", "لم يتغيّر شيء منذ آخر استخراج.")}</span>}
          </div>
          {build && <BuildProgress build={build} />}
          {!hasLecture && <p className="text-muted-foreground">{t("Approve at least one page of a processed lecture before starting extraction.", "اعتمد صفحة واحدة على الأقل من محاضرة معالجة قبل بدء الاستخراج.")}</p>}
          {importing && <p className="text-muted-foreground">{t("Some files are still processing; they join the next run.", "ما زالت بعض الملفات قيد المعالجة وستدخل في التشغيل التالي.")}</p>}
          {handoffError && <p role="alert" className="text-danger">{handoff.status === "failed"
            ? <FailureReason code={handoff.error_code} />
            : t("The requested build is missing from the course history.", "البناء المطلوب غير موجود في سجل المقرر.")}</p>}
          {startError && <p role="alert" className="text-danger">{t(startError.en, startError.ar)}</p>}
          {historyError && <div role="alert" className="flex flex-wrap items-center gap-2 text-danger">
            <span>{t("Build progress could not be loaded.", "تعذّر تحميل تقدم البناء.")} {t(historyError.en, historyError.ar)}</span>
            <Button variant="outline" size="sm" disabled={!online} onClick={() => void refresh()}>{t("Retry", "إعادة المحاولة")}</Button>
          </div>}
        </div>
        <ConfidenceThreshold courseId={courseId} confidence={confidence} online={online} />
      </div>
    </Card>
  );
}

function BuildProgress({ build }: { build: KnowledgeBuild }) {
  const { t, num } = useInstructor();
  const total = build.documents.length;
  const done = build.documents.filter(document => document.status === "completed").length;
  const overview = t(`${num(done)} of ${num(total)} documents processed`, `تمت معالجة ${num(done)} من ${num(total)} مستندات`);
  const { concepts_found: concepts, links_found: links } = build;
  const reason = build.no_links_reason && linkReasons[build.no_links_reason];
  return (
    <div className="space-y-3">
      {total > 0 && <>
        <Progress value={100 * done / total} tone={build.status === "completed" ? "success" : build.status === "failed" ? "danger" : "progress"}
          aria-label={t("Extraction progress", "تقدم الاستخراج")} aria-valuetext={overview} />
        <p className="font-medium">{overview}</p>
      </>}
      {concepts != null && links != null ? <p className="text-muted-foreground">
        {t(`${num(concepts)} concepts · ${num(links)} links found`, `${num(concepts)} مفاهيم · ${num(links)} روابط عُثر عليها`)}
      </p> : <p className="text-muted-foreground">{t("Discovery counts are unavailable for this build.", "أعداد المفاهيم والروابط غير متاحة لهذا البناء.")}</p>}
      {links === 0 && <p className="text-muted-foreground">
        {reason ? t(reason[0], reason[1]) : active(build.status)
          ? t("Link counts update when each document finishes.", "يتحدّث عدد الروابط عند انتهاء كل مستند.")
          : t("The build ended before any links were found.", "انتهى البناء قبل العثور على أي روابط.")}
      </p>}
      {total > 0 && <ul className="divide-y rounded-lg border px-3">
        {build.documents.map(document => (
          <li key={document.version_id} className="space-y-1 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words font-medium" dir="auto">{document.title}</span>
              <Badge tone={statusTone[document.status]}>{t(...statusCopy[document.status])}</Badge>
            </div>
            {document.completedSteps != null && <p className="text-xs text-muted-foreground">
              {t(`${num(document.completedSteps)} ${document.completedSteps === 1 ? "step" : "steps"} completed`, `الخطوات المكتملة ${num(document.completedSteps)}`)}
            </p>}
            {document.status === "failed" && <p className="text-xs text-danger"><FailureReason code={document.error_code} /></p>}
          </li>
        ))}
      </ul>}
    </div>
  );
}

function FailureReason({ code }: { code?: string | null }) {
  const { t } = useInstructor();
  const reason = code ? failureReasons[code] : undefined;
  return reason ? t(reason.en, reason.ar)
    : t("The engine could not finish extraction.", "تعذّر على المحرك إكمال الاستخراج.");
}
