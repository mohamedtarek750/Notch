"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { useInstructor } from "@/features/instructor/portal/context";
import type { MaterialSource } from "@/services/api-types";

const sourceErrors = {
  not_stored: ["This material was added before original files were kept.", "أُضيفت هذه المادة قبل بدء الاحتفاظ بالملفات الأصلية."],
  removed: ["The original file is no longer stored.", "لم يعد الملف الأصلي محفوظًا."],
  not_pdf: ["The original file is unavailable in PDF format.", "الملف الأصلي غير متاح بصيغة PDF."],
} as const;

export function LecturePdf({ url, page, zoom, source, online }: {
  url: string; page: number; zoom: number; source: MaterialSource; online: boolean;
}) {
  const { t, num } = useInstructor();
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; pdf?: PDFDocumentProxy }>();
  const [rendered, setRendered] = useState<{ key: string; success: boolean }>();
  const key = `${url}:${attempt}:${online}`;
  const pdf = loaded?.key === key ? loaded.pdf : undefined;
  const renderKey = `${key}:${page}:${zoom}:${width}`;
  const ready = rendered?.key === renderKey && rendered.success;
  const failed = (loaded?.key === key && !pdf) || (rendered?.key === renderKey && !rendered.success);

  useEffect(() => {
    if (!source.available || !online) return;
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      try {
        const lib = await import("pdfjs-dist");
        if (!active) return;
        lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
        task = lib.getDocument({ url, useWasm: false });
        const pdf = await task.promise;
        if (active) setLoaded({ key, pdf });
      } catch {
        if (active) setLoaded({ key });
      }
    }
    void load();
    return () => { active = false; void task?.destroy().catch(() => {}); };
  }, [url, key, online, source.available]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setWidth(Math.floor(entries[0].contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!pdf || !width || !element) return;
    let active = true;
    let rendering: RenderTask | undefined;
    async function render(document: PDFDocumentProxy, target: HTMLCanvasElement) {
      try {
        const current = await document.getPage(page);
        if (!active) return;
        const original = current.getViewport({ scale: 1 });
        const view = current.getViewport({ scale: width * zoom / (100 * original.width) });
        const density = Math.min(window.devicePixelRatio || 1, 8192 / Math.max(view.width, view.height));
        target.width = Math.ceil(view.width * density);
        target.height = Math.ceil(view.height * density);
        target.style.width = `${view.width}px`;
        target.style.height = `${view.height}px`;
        rendering = current.render({ canvas: target, viewport: view, transform: [density, 0, 0, density, 0, 0] });
        await rendering.promise;
        if (active) setRendered({ key: renderKey, success: true });
      } catch {
        if (active) setRendered({ key: renderKey, success: false });
      }
    }
    void render(pdf, element);
    return () => { active = false; rendering?.cancel(); };
  }, [pdf, page, zoom, width, renderKey]);

  const open = (
    <a href={`${url}#page=${page}`} target="_blank" rel="noopener noreferrer"
      className={failed ? "font-medium text-primary underline" : "sr-only focus:not-sr-only focus:block focus:px-3 focus:py-2"}>
      {t("Open original PDF in a new tab", "افتح ملف PDF الأصلي في علامة تبويب جديدة")}
    </a>
  );
  const unavailable = source.available ? undefined : sourceErrors[source.reason];
  const message = unavailable ? t(unavailable[0], unavailable[1]) : !online ? t("Reconnect to open the PDF.", "أعد الاتصال لفتح ملف PDF.")
    : failed ? t("The PDF page could not be opened.", "تعذّر فتح صفحة ملف PDF.")
      : t("Loading PDF…", "جارٍ تحميل ملف PDF…");

  return (
    <div ref={viewport} className="max-h-[70svh] overflow-auto rounded-lg border bg-muted/30" dir="ltr">
      {!ready && <div className="grid min-h-44 content-center justify-items-center gap-3 px-4 py-6 text-center text-sm text-muted-foreground"
        role={failed ? "alert" : "status"}>
        <p dir="auto">{message}</p>
        {failed && <>
          <Button variant="outline" size="sm" onClick={() => retry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button>
          {open}
        </>}
      </div>}
      <canvas ref={canvas} role="img" aria-label={t(`Original lecture PDF, page ${num(page)}`, `ملف PDF الأصلي للمحاضرة، الصفحة ${num(page)}`)}
        className={ready ? "mx-auto block max-w-none bg-white" : "hidden"} />
      {ready && open}
    </div>
  );
}
