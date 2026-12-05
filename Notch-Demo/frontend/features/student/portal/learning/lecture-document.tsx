"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import styles from "./learning-page.module.css";
import { useLearningSession as useLiveSession } from "./session";

/** The lecture's own PDF, one page at a time, for the Content panel of the learning page. */
export function LectureDocument({ url, title }: { url: string; title: string }) {
  const { t } = useLiveSession();
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [attempt, retry] = useState(0);
  const key = `${url}:${attempt}`;
  const [loaded, setLoaded] = useState<{ key: string; pdf?: PDFDocumentProxy }>();
  const [rendered, setRendered] = useState<{ key: string; ok: boolean }>();
  const pdf = loaded?.key === key ? loaded.pdf : undefined;
  const pages = pdf?.numPages ?? 0;
  const renderKey = `${key}:${page}:${zoom}:${width}`;
  const ready = rendered?.key === renderKey && rendered.ok;
  const failed = (loaded?.key === key && !pdf) || (rendered?.key === renderKey && !rendered.ok);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    (async () => {
      try {
        const lib = await import("pdfjs-dist");
        if (!active) return;
        lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
        task = lib.getDocument({ url, useWasm: false, withCredentials: true });
        const document = await task.promise;
        if (active) setLoaded({ key, pdf: document });
      } catch {
        if (active) setLoaded({ key });
      }
    })();
    return () => { active = false; void task?.destroy().catch(() => {}); };
  }, [url, key]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setWidth(Math.floor(entries[0].contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !width || !target) return;
    let active = true;
    let rendering: RenderTask | undefined;
    (async () => {
      try {
        const current = await pdf.getPage(Math.min(page, pdf.numPages));
        if (!active) return;
        const original = current.getViewport({ scale: 1 });
        const view = current.getViewport({ scale: (width - 2) * zoom / (100 * original.width) });
        const density = Math.min(window.devicePixelRatio || 1, 8192 / Math.max(view.width, view.height));
        target.width = Math.ceil(view.width * density);
        target.height = Math.ceil(view.height * density);
        target.style.width = `${view.width}px`;
        target.style.height = `${view.height}px`;
        rendering = current.render({ canvas: target, viewport: view, transform: [density, 0, 0, density, 0, 0] });
        await rendering.promise;
        if (active) setRendered({ key: renderKey, ok: true });
      } catch {
        if (active) setRendered({ key: renderKey, ok: false });
      }
    })();
    return () => { active = false; rendering?.cancel(); };
  }, [pdf, page, zoom, width, renderKey]);

  return <div className={styles.content}>
    <p dir="auto">{title}</p>
    <div ref={viewport} className={styles.documentPage} dir="ltr">
      {!ready && <div className={styles.documentStatus} role={failed ? "alert" : "status"}>
        {failed ? <>
          <span>{t("The lecture file could not be opened.", "تعذّر فتح ملف المحاضرة.")}</span>
          <button type="button" onClick={() => retry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</button>
        </> : t("Loading the lecture…", "جارٍ تحميل المحاضرة…")}
      </div>}
      <canvas ref={canvas} role="img" aria-label={t(`Lecture page ${page}`, `صفحة المحاضرة ${page}`)} className={ready ? undefined : styles.hidden} />
    </div>
    <div className={styles.docControls}>
      <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("Previous", "السابق")}</button>
      <span dir="ltr">{page} / {pages || "–"}</span>
      <button type="button" disabled={!pages || page >= pages} onClick={() => setPage(page + 1)}>{t("Next", "التالي")}</button>
      <button type="button" aria-label={t("Zoom out", "تصغير")} disabled={zoom <= 75} onClick={() => setZoom(zoom - 25)}>−</button>
      <span dir="ltr">{zoom}%</span>
      <button type="button" aria-label={t("Zoom in", "تكبير")} disabled={zoom >= 150} onClick={() => setZoom(zoom + 25)}>+</button>
      <a href={`${url}#page=${page}`} target="_blank" rel="noopener noreferrer">{t("Open PDF", "فتح الملف")}</a>
    </div>
  </div>;
}
