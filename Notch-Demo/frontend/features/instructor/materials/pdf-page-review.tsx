"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink, FileText, Loader2, WifiOff, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useOnline } from "@/features/instructor/approvals/knowledge-graph/use-online";
import { useInstructor } from "@/features/instructor/portal/context";
import { fieldClass } from "@/features/instructor/portal/forms";
import { cn } from "@/lib/utils";
import { api } from "@/services/api-client";
import type { Material, MaterialPage, MaterialSource, PageReview, PageStatus } from "@/services/api-types";
import { boundedPage, materialSourceUrl } from "./page-review-navigation";

const statusCopy = {
  pending: ["Pending", "قيد المراجعة"],
  approved: ["Approved", "معتمد"],
  quarantined: ["Quarantined", "معزول"],
  rejected: ["Rejected", "مرفوض"],
} as const;

const statusTone = {
  pending: "warning", approved: "success", quarantined: "neutral", rejected: "danger",
} as const;

const unavailableCopy: Record<NonNullable<MaterialSource["reason"]>, readonly [string, string]> = {
  not_stored: ["This material was added before original files were kept.", "أُضيفت هذه المادة قبل بدء الاحتفاظ بالملفات الأصلية."],
  removed: ["The original file is no longer stored.", "لم يعد الملف الأصلي محفوظًا."],
  not_pdf: ["Preview is available for PDF files only.", "المعاينة متاحة لملفات PDF فقط."],
};

const noSubscribe = () => () => {};
const hasInlinePdf = () => navigator.pdfViewerEnabled === true;
const noInlinePdf = () => false;

export function ReviewStatus({ status }: { status: PageStatus }) {
  const { t } = useInstructor();
  const [en, ar] = statusCopy[status];
  return <Badge tone={statusTone[status]}>{t(en, ar)}</Badge>;
}

function OriginalPdf({ baseUrl, page, source, online, onRefresh }: {
  baseUrl: string;
  page: number;
  source?: MaterialSource;
  online: boolean;
  onRefresh: () => void;
}) {
  const { t } = useInstructor();
  const inline = useSyncExternalStore(noSubscribe, hasInlinePdf, noInlinePdf);
  const [attempt, setAttempt] = useState(0);
  const [check, setCheck] = useState<{ key: string; ok: boolean }>();
  const [loadedFrame, setLoadedFrame] = useState("");
  const [failedFrame, setFailedFrame] = useState("");
  const key = `${baseUrl}:${attempt}`;
  // Native viewers may ignore hash changes on an already loaded PDF.
  const frameKey = `${key}:${page}`;
  const canOpen = source?.available === true;
  const src = `${baseUrl}#page=${page}`;
  useEffect(() => {
    if (!online || !canOpen) return;
    const controller = new AbortController();
    void fetch(baseUrl, {
      method: "HEAD", credentials: "same-origin", cache: "no-store", signal: controller.signal,
    }).then(response => {
      setCheck({ key, ok: response.ok && response.headers.get("Content-Type") === "application/pdf" });
    }).catch(() => {
      if (!controller.signal.aborted) setCheck({ key, ok: false });
    });
    return () => controller.abort();
  }, [baseUrl, canOpen, key, online]);

  if (!online) {
    return <PreviewMessage icon={WifiOff}>{t("You are offline. Reconnect to open the PDF and submit a decision.", "أنت غير متصل. أعد الاتصال لفتح ملف PDF وإرسال قرارك.")}</PreviewMessage>;
  }
  if (source?.available === false) {
    return <PreviewMessage icon={FileText}>{t(...unavailableCopy[source.reason])}</PreviewMessage>;
  }
  if (!source || (check?.key === key && !check.ok) || failedFrame === frameKey) {
    return <PreviewMessage icon={FileText} error>
      <p>{t("The PDF could not be opened.", "تعذّر فتح ملف PDF.")}</p>
      <Button variant="outline" onClick={source ? () => setAttempt(value => value + 1) : onRefresh}>{t("Retry", "إعادة المحاولة")}</Button>
    </PreviewMessage>;
  }
  if (check?.key !== key) {
    return <PreviewMessage icon={Loader2} animate>{t("Loading PDF…", "جارٍ تحميل ملف PDF…")}</PreviewMessage>;
  }
  const openLink = (
    <Button asChild variant="outline" size="sm" className="min-h-11">
      <a href={src} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t("Open in new tab", "فتح في علامة تبويب جديدة")}</a>
    </Button>
  );
  if (!inline) {
    return <PreviewMessage icon={FileText}>
      <p>{t("Open the PDF in a new tab to view this page.", "افتح ملف PDF في علامة تبويب جديدة لعرض هذه الصفحة.")}</p>
      {openLink}
    </PreviewMessage>;
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="relative min-w-0 overflow-hidden rounded-lg border bg-muted">
        {loadedFrame !== frameKey && <p role="status" className="absolute inset-x-0 top-2 mx-auto w-fit rounded-lg bg-card px-3 py-2 text-sm shadow-sm">{t("Loading PDF…", "جارٍ تحميل ملف PDF…")}</p>}
        <iframe key={frameKey} src={src} title={t("Original lecture PDF", "ملف PDF الأصلي للمحاضرة")} onLoad={() => setLoadedFrame(frameKey)} onError={() => setFailedFrame(frameKey)} className="block h-[55svh] min-h-56 w-full xl:h-[clamp(24rem,48svh,40rem)]" />
      </div>
      <div className="flex justify-end">{openLink}</div>
    </div>
  );
}

function PreviewMessage({ icon: Icon, children, animate, error }: {
  icon: typeof FileText;
  children: React.ReactNode;
  animate?: boolean;
  error?: boolean;
}) {
  return (
    <div role={error ? "alert" : "status"} className="grid min-h-44 place-items-center rounded-lg border bg-muted/40 p-5 text-center text-sm text-muted-foreground">
      <div className="flex max-w-md flex-col items-center gap-3">
        <Icon className={cn("size-6 text-primary", animate && "motion-safe:animate-spin")} aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

const localDigits = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
type ReviewDecision = PageReview["status"];

function PageNumber({ page, count, goTo }: { page: number; count: number; goTo: (page: number) => void }) {
  const { t, num } = useInstructor();
  const [value, setValue] = useState(num(page));
  return (
    <form className="flex items-center gap-2" onSubmit={event => {
      event.preventDefault();
      const digits = value.trim().replace(/[٠-٩۰-۹]/g, digit => String(localDigits.indexOf(digit) % 10));
      const requested = /^\d+$/.test(digits) ? boundedPage(Number(digits), count) : page;
      goTo(requested);
      setValue(num(requested));
    }}>
      <label className="flex items-center gap-2 text-sm">
        <span className="sr-only">{t("Page number", "رقم الصفحة")}</span>
        <input className={cn(fieldClass, "h-11 w-16 text-center tabular-nums")} value={value} onChange={event => setValue(event.target.value)} inputMode="numeric" maxLength={6} />
      </label>
      <span className="text-sm text-muted-foreground">{t(`of ${num(count)}`, `من ${num(count)}`)}</span>
      <Button type="submit" variant="ghost" className="px-2">{t("Go", "انتقال")}</Button>
    </form>
  );
}

export function PdfPageReview({ canReview, ...props }: {
  courseId: string;
  canReview: boolean;
  material: Material;
  page: number;
  onPage: (page: number) => void;
  onDecision: (page: MaterialPage, status: ReviewDecision) => void;
  onClose: () => void;
  onRefresh: () => void;
  quarantine?: boolean;
}) {
  if (!canReview) return null;
  return <ReviewPane {...props} />;
}

function ReviewPane({ courseId, material, page, onPage, onDecision, onClose, onRefresh, quarantine }:
  Omit<Parameters<typeof PdfPageReview>[0], "canReview">) {
  const { t, num, language } = useInstructor();
  const online = useOnline();
  const heading = useId();
  const focus = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [decisions, setDecisions] = useState<Partial<Record<string, ReviewDecision>>>({});
  const pages = material.pages ?? [];
  const selected = pages.find(row => row.page === page);
  const status = selected && (decisions[selected.id] ?? selected.status);
  const count = Math.max(page, material.page_count ?? 0, ...pages.map(row => row.page));
  const goTo = (value: number) => {
    setFailure("");
    onPage(boundedPage(value, count));
  };
  useEffect(() => { focus.current?.focus(); }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      onClose();
      return;
    }
    if (
      event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented ||
      (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))
    ) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      goTo(page + (event.key === (language === "ar" ? "ArrowLeft" : "ArrowRight") ? 1 : -1));
    }
  };
  async function decide(decision: ReviewDecision) {
    if (!selected || status !== "pending" || !online || busy) return;
    setBusy(true);
    setFailure("");
    try {
      await api.reviewPage(courseId, material.id, selected.id, { status: decision });
      setDecisions(current => ({ ...current, [selected.id]: decision }));
      onDecision(selected, decision);
    } catch {
      setFailure(t("The decision could not be saved. Try again.", "تعذّر حفظ القرار. حاول مرة أخرى."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card as="section" onKeyDown={onKeyDown} aria-labelledby={heading} dir={language === "ar" ? "rtl" : "ltr"} className="min-w-0 space-y-4 p-3 sm:p-5">
      <header className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 ref={focus} tabIndex={-1} id={heading} className="scroll-mt-24 text-lg font-semibold">{t("Page review", "مراجعة الصفحة")}</h2>
          <p className="break-words text-sm text-muted-foreground">{material.title}</p>
        </div>
        <Button variant="ghost" onClick={onClose} aria-label={t("Close page review", "إغلاق مراجعة الصفحة")} className="size-11 p-0"><X aria-hidden="true" /></Button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y py-2">
        <div className="flex gap-2">
          <Button variant="outline" className="px-2 sm:px-3" disabled={page <= 1} onClick={() => goTo(page - 1)} aria-label={t("Previous page", "الصفحة السابقة")}><ArrowLeft aria-hidden="true" className="rtl:rotate-180" />{t("Previous", "السابق")}</Button>
          <Button variant="outline" className="px-2 sm:px-3" disabled={page >= count} onClick={() => goTo(page + 1)} aria-label={t("Next page", "الصفحة التالية")}>{t("Next", "التالي")}<ArrowRight aria-hidden="true" className="rtl:rotate-180" /></Button>
        </div>
        <PageNumber key={`${material.id}:${page}:${language}`} page={page} count={count} goTo={goTo} />
      </div>
      <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(13rem,17rem)]">
        <OriginalPdf baseUrl={materialSourceUrl(courseId, material.id)} page={page} source={material.source} online={online} onRefresh={onRefresh} />
        <div className="sticky bottom-0 z-10 space-y-2 rounded-lg border bg-card p-3 shadow-sm xl:static xl:self-start">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{t(`Page ${num(page)}`, `صفحة ${num(page)}`)} {status && <ReviewStatus status={status} />}</p>
          {status === "pending" && <div className="flex flex-wrap gap-2">
            <Button className="px-3" disabled={!online || busy} onClick={() => void decide("approved")}><Check aria-hidden="true" />{t("Approve", "اعتماد")}</Button>
            <Button className="px-3 text-danger" variant="outline" disabled={!online || busy} onClick={() => void decide("rejected")}><X aria-hidden="true" />{t("Reject", "رفض")}</Button>
            {quarantine && <Button className="px-3" variant="outline" disabled={!online || busy} onClick={() => void decide("quarantined")}>{t("Quarantine", "عزل")}</Button>}
          </div>}
          {!selected && <p className="text-sm text-muted-foreground">{t("There is no extracted page to review.", "لا توجد صفحة مستخرجة للمراجعة.")}</p>}
          {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
        </div>
      </div>
    </Card>
  );
}
