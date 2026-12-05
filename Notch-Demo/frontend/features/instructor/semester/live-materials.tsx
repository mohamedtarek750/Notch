"use client";

import { useId, useRef, useState } from "react";
import { Check, FileText, Loader2, Replace } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { instructorApi } from "@/features/instructor/live/instructor-api";
import type { LiveCourse } from "@/features/instructor/live/session";
import { nextPendingPage } from "@/features/instructor/materials/page-review-navigation";
import { PdfPageReview, ReviewStatus } from "@/features/instructor/materials/pdf-page-review";
import { useInstructor } from "@/features/instructor/portal/context";
import { fieldClass } from "@/features/instructor/portal/forms";
import { SectionTitle } from "@/features/instructor/portal/ui";
import { cn } from "@/lib/utils";
import type { Material, SessionType } from "@/services/api-types";
import { ACCEPT, acceptsFile, errorText, failureText, fileState, materialAnchor, materialKey, pendingPages, titleFromFileName, type Copy, type FileState, type MaterialKind } from "./live-model";
import { MaterialDropzone } from "./material-dropzone";

type MaterialActions = {
  course: LiveCourse;
  online: boolean;
  onUploaded: (material: Material) => void;
  onChanged: (message: string) => void;
  onRefresh: () => void;
};

export function LiveMaterials({ lectures, references, duplicates, ...actions }: MaterialActions & {
  lectures: Material[];
  references: Material[];
  duplicates: Material[];
}) {
  const { t, num } = useInstructor();
  const [review, setReview] = useState<{ materialId: string; page: number }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = [...lectures, ...references].find(material => material.id === review?.materialId);
  const openReview = (material: Material, page: number, button: HTMLButtonElement) => {
    trigger.current = button;
    setReview({ materialId: material.id, page });
  };

  return (
    <>
      {!actions.course.can_review && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        {t("Only course reviewers can upload files, review pages or change lecture numbers.", "يمكن لمراجعي المقرر فقط رفع الملفات ومراجعة الصفحات وتغيير أرقام المحاضرات.")}
      </p>}
      <section className="grid gap-6 lg:grid-cols-2" aria-label={t("Uploads", "الرفع")}>
        <MaterialPanel {...actions} kind="lecture" items={lectures} duplicates={duplicates.filter(m => m.role !== "umbrella")} onReview={openReview} review={review} />
        <MaterialPanel {...actions} kind="umbrella" items={references} duplicates={duplicates.filter(m => m.role === "umbrella")} onReview={openReview} review={review} />
      </section>
      {selected && review && <PdfPageReview
        key={selected.id} courseId={actions.course.id} canReview={actions.course.can_review} material={selected}
        page={review.page} onPage={page => setReview({ materialId: selected.id, page })}
        onDecision={page => {
          const next = nextPendingPage(selected.pages ?? [], page.page);
          setReview(current => current?.materialId === selected.id && current.page === page.page && next
            ? { materialId: selected.id, page: next.page } : current);
          actions.onChanged(t(`Decision saved for page ${num(page.page)}.`, `تم حفظ القرار للصفحة ${num(page.page)}.`));
        }}
        onRefresh={actions.onRefresh} onClose={() => { setReview(undefined); trigger.current?.focus(); }} quarantine
      />}
    </>
  );
}

/** Session type of a lecture file; the label shown to students stays the file's own title. */
const SESSION_TYPE_COPY: Record<SessionType, Copy> = {
  lecture: { en: "Lecture", ar: "محاضرة" },
  tutorial: { en: "Tutorial", ar: "حصة تمارين" },
  lab: { en: "Lab", ar: "مختبر" },
};

const fileTone: Record<FileState, "progress" | "danger" | "warning" | "success"> = { processing: "progress", failed: "danger", ready: "warning", published: "success" };

export function FileBadge({ material }: { material: Material }) {
  const { t } = useInstructor();
  const state = fileState(material);
  const label = {
    processing: t("Processing", "قيد المعالجة"),
    failed: t("Failed", "تعذّرت المعالجة"),
    ready: pendingPages(material) > 0 ? t("Needs page review", "يحتاج مراجعة الصفحات") : t("Unpublished", "غير منشور"),
    published: t("Published", "منشور"),
  }[state];
  return <Badge tone={fileTone[state]}>{state === "processing" && <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden="true" />}{label}</Badge>;
}

type Upload = { id: number; name: string; revisionOf?: string; progress?: number; error?: Copy };

function MaterialPanel({ course, kind, items, duplicates, online, onUploaded, onChanged, onRefresh, onReview, review }: MaterialActions & {
  kind: MaterialKind;
  items: Material[];
  duplicates: Material[];
  onReview: (material: Material, page: number, button: HTMLButtonElement) => void;
  review?: { materialId: string; page: number };
}) {
  const { t, language, num } = useInstructor();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [sessionType, setSessionType] = useState<SessionType>("lecture");
  const sessionTypeId = useId();
  const uploadId = useRef(0);
  const lecture = kind === "lecture";
  const disabled = !online || !course.can_review;
  const validate = (file: File) => acceptsFile(kind, file.name) ? undefined : t(
    lecture ? `${file.name} must be a PDF.` : `${file.name} must be a PDF, text or Markdown file.`,
    lecture ? `يجب أن يكون ${file.name} ملف PDF.` : `يجب أن يكون ${file.name} ملف PDF أو نص أو Markdown.`,
  );

  async function uploadFiles(files: File[], revisionOf?: string) {
    if (disabled) return;
    const records = files.map(file => ({ id: ++uploadId.current, name: file.name, revisionOf }));
    setUploads(current => [...current.filter(row => !row.error || row.revisionOf !== revisionOf || !files.some(f => f.name === row.name)), ...records]);
    await Promise.all(files.map(async (file, index) => {
      const { id } = records[index];
      try {
        // A revision keeps its original's session type; new lecture files use the chosen one.
        const chosen = lecture && !revisionOf && sessionType !== "lecture" ? { session_type: sessionType } : {};
        const material = await instructorApi.upload(course.id, { file, kind, title: titleFromFileName(file.name), locale: language, revision_of: revisionOf, ...chosen },
          percent => setUploads(current => current.map(row => row.id === id ? { ...row, progress: percent } : row)));
        onUploaded(material);
        setUploads(current => current.filter(row => row.id !== id));
      } catch (cause) {
        setUploads(current => current.map(row => row.id === id ? { ...row, error: errorText(cause) } : row));
      }
    }));
    onRefresh();
  }

  return (
    <Card className="min-w-0 p-5 sm:p-6">
      <SectionTitle
        title={lecture ? t("Lecture Materials", "مواد المحاضرات") : t("Reference Materials", "المواد المرجعية")}
        description={lecture
          ? t("What you will teach this semester, by lecture number and title.", "ما ستدرّسه هذا الفصل بحسب رقم المحاضرة وعنوانها.")
          : t("Textbooks and supplementary files used to find links between concepts.", "كتب وملفات داعمة تُستخدم للعثور على الروابط بين المفاهيم.")}
      />
      <MaterialDropzone
        title={lecture ? t("Drop lecture files here", "أسقط ملفات المحاضرات هنا") : t("Drop reference files here", "أسقط الملفات المرجعية هنا")}
        hint={lecture
          ? t("Each file becomes a lecture. Set its number below.", "يصبح كل ملف محاضرة. حدّد رقمها أدناه.")
          : t("Kept separate from lecture materials.", "منفصلة عن مواد المحاضرات.")}
        formats={lecture ? t("PDF only", "PDF فقط") : t("PDF, text or Markdown", "PDF أو نص أو Markdown")}
        accept={ACCEPT[kind]} disabled={disabled} validate={validate} onFiles={files => void uploadFiles(files)}
      />
      {lecture && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor={sessionTypeId} className="font-medium">{t("Session type for new files", "نوع الجلسة للملفات الجديدة")}</label>
        <select id={sessionTypeId} data-testid="session-type" className={cn(fieldClass, "h-9 w-auto")} value={sessionType} disabled={disabled}
          onChange={event => setSessionType(event.target.value as SessionType)}>
          {(Object.keys(SESSION_TYPE_COPY) as SessionType[]).map(type => <option key={type} value={type}>{t(SESSION_TYPE_COPY[type].en, SESSION_TYPE_COPY[type].ar)}</option>)}
        </select>
      </div>}
      {(items.length > 0 || uploads.length > 0 || duplicates.length > 0) && (
        <ul className="mt-4 space-y-3">
          {uploads.map(upload => (
            <li key={upload.id} className="space-y-1 rounded-xl border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-all font-medium" dir="auto">{upload.name}</span>
                <Badge tone={upload.error ? "danger" : "progress"}>
                  {!upload.error && <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden="true" />}
                  {upload.error ? t("Upload failed", "تعذّر الرفع") : t("Uploading", "جارٍ الرفع")}
                </Badge>
              </div>
              {!upload.error && upload.progress !== undefined && <div className="flex items-center gap-3">
                <Progress value={upload.progress} aria-label={t(`Upload progress for ${upload.name}`, `تقدم رفع ${upload.name}`)} />
                <span className="text-xs tabular-nums">{num(upload.progress)}%</span>
              </div>}
              <p role={upload.error ? "alert" : "status"} className={cn("text-xs", upload.error ? "text-danger" : "sr-only")}>
                {upload.error ? t(upload.error.en, upload.error.ar) : t(`Uploading ${upload.name}`, `جارٍ رفع ${upload.name}`)}
              </p>
            </li>
          ))}
          {duplicates.map(material => (
            <li key={materialKey(material)} className="rounded-xl border bg-secondary/35 p-3 text-sm" role="status">
              <span className="break-all font-medium" dir="auto">{material.file_name ?? material.title}</span>
              {" · "}{t("already added", "أُضيف مسبقًا")}.
              <p className="mt-1 text-xs text-muted-foreground">
                {lecture
                  ? material.lecture_number == null ? t("Lectures", "المحاضرات") : t(`Lecture ${num(material.lecture_number)}`, `المحاضرة ${num(material.lecture_number)}`)
                  : t("References", "المراجع")}
                {" · "}
                {material.current_version === false ? <>{material.title} ({t("older version", "نسخة سابقة")})</>
                  : <a href={`#${encodeURIComponent(materialAnchor(material))}`} className="font-medium text-primary underline">{material.title}</a>}
              </p>
            </li>
          ))}
          {items.map(material => (
            <li id={materialAnchor(material)} key={materialKey(material)} className="scroll-mt-24 rounded-xl border p-3" data-testid={`${kind}-row`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium"><FileText className="size-4 shrink-0 text-primary" aria-hidden="true" /><span className="break-all" dir="auto">{material.title}</span>
                  {lecture && material.session_type && material.session_type !== "lecture" && <Badge tone="outline">{t(SESSION_TYPE_COPY[material.session_type].en, SESSION_TYPE_COPY[material.session_type].ar)}</Badge>}</span>
                <FileBadge material={material} />
              </div>
              {!material.duplicate_of && material.file_name && material.file_name !== material.title &&
                <p className="mt-1 truncate text-xs text-muted-foreground" dir="auto">{material.file_name}</p>}
              <MaterialStatus material={material} />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {course.can_review && lecture && fileState(material) !== "failed" &&
                  <LectureNumber key={material.lecture_number ?? "unnumbered"} course={course} material={material} disabled={disabled} onSaved={onChanged} />}
                {course.can_review && (fileState(material) === "ready" || fileState(material) === "published") &&
                  <ReplaceFile material={material} disabled={disabled || uploads.some(row => row.revisionOf === material.id && !row.error)}
                    accept={ACCEPT[kind]} validate={validate} onPick={file => void uploadFiles([file], material.id)} />}
              </div>
              {!!material.pages?.length && <details className="mt-2 border-t pt-2">
                <summary className="w-fit cursor-pointer rounded text-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {course.can_review ? t("Review pages", "مراجعة الصفحات") : t("Pages", "الصفحات")}
                </summary>
                <ol className="mt-2 divide-y">
                  {material.pages.map(page => <li key={page.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="flex flex-wrap items-center gap-2">{t(`Page ${num(page.page)}`, `صفحة ${num(page.page)}`)} <ReviewStatus status={page.status} /></span>
                    {course.can_review && <Button size="sm" variant="outline"
                      aria-label={t(`Review page ${num(page.page)}`, `مراجعة الصفحة ${num(page.page)}`)}
                      aria-current={review?.materialId === material.id && review.page === page.page ? "true" : undefined}
                      onClick={event => onReview(material, page.page, event.currentTarget)}>{t("Review page", "مراجعة الصفحة")}</Button>}
                  </li>)}
                </ol>
              </details>}
            </li>
          ))}
        </ul>
      )}
      {!items.length && !uploads.length && !duplicates.length && <p className="mt-4 text-sm text-muted-foreground">{lecture ? t("No lectures uploaded yet.", "لم تُرفع أي محاضرة بعد.") : t("No reference files yet.", "لا توجد ملفات مرجعية بعد.")}</p>}
    </Card>
  );
}

function MaterialStatus({ material }: { material: Material }) {
  const { t, num } = useInstructor();
  const state = fileState(material);
  if (state === "failed") {
    const reason = failureText(material.error_code);
    return <p className="mt-1 text-xs text-danger">{t(reason.en, reason.ar)}</p>;
  }
  if (state === "ready" && material.pages?.length && material.pages.every(page => page.status === "quarantined" || page.status === "rejected")) {
    return <p className="mt-1 text-xs text-warning-ink">{t("All pages were quarantined or rejected. This file has no approved evidence.", "عُزلت كل الصفحات أو رُفضت. لا توجد أدلة معتمدة في هذا الملف.")}</p>;
  }
  return <p className="mt-1 text-xs text-muted-foreground">{state === "processing"
    ? t("The server is reading this file.", "يقرأ الخادم هذا الملف.")
    : t(`${num(material.page_count ?? 0)} pages · ${num(pendingPages(material))} to review`, `الصفحات: ${num(material.page_count ?? 0)} · للمراجعة: ${num(pendingPages(material))}`)}</p>;
}

function ReplaceFile({ material, accept, disabled, validate, onPick }: {
  material: Material;
  accept: string;
  disabled: boolean;
  validate: (file: File) => string | undefined;
  onPick: (file: File) => void;
}) {
  const { t } = useInstructor();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  return (
    <>
      <input ref={input} type="file" accept={accept} hidden disabled={disabled} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        const reason = validate(file);
        setError(reason);
        if (!reason) onPick(file);
      }} />
      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => input.current?.click()}
        aria-label={t(`Replace ${material.title}`, `استبدال ${material.title}`)}><Replace aria-hidden="true" />{t("Replace", "استبدال")}</Button>
      {error && <span role="alert" className="basis-full text-xs text-danger">{error}</span>}
    </>
  );
}

function LectureNumber({ course, material, disabled, onSaved }: {
  course: LiveCourse;
  material: Material;
  disabled: boolean;
  onSaved: (message: string) => void;
}) {
  const { t, num } = useInstructor();
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = draft ?? (material.lecture_number == null ? "" : String(material.lecture_number));
  const waiting = fileState(material) === "processing";
  const parsed = value.trim() === "" ? null : Number(value);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1 && parsed <= 200);
  const changed = parsed !== (material.lecture_number ?? null);
  const available = !waiting && !disabled && !busy;

  async function save() {
    if (!available || !valid || !changed) return;
    setBusy(true);
    setError("");
    try {
      await instructorApi.setLectureNumber(course.id, material.id, parsed);
      onSaved(parsed === null
        ? t(`Removed the number of “${material.title}”.`, `أُزيل رقم «${material.title}».`)
        : t(`“${material.title}” is lecture ${num(parsed)}.`, `«${material.title}» هي المحاضرة ${num(parsed)}.`));
    } catch (cause) {
      const reason = errorText(cause);
      setError(t(reason.en, reason.ar));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">{t("Lecture number", "رقم المحاضرة")}</label>
      <input id={id} type="number" min={1} max={200} inputMode="numeric" className={cn(fieldClass, "h-9 w-20 text-center")}
        value={value} disabled={!available} aria-invalid={!valid || !!error} onChange={event => { setDraft(event.target.value); setError(""); }} />
      <Button type="submit" size="sm" variant="secondary" disabled={!available || !valid || !changed}>
        {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}{t("Save", "حفظ")}
      </Button>
      {waiting && <span className="text-xs text-muted-foreground">{t("Can be numbered after processing.", "يمكن ترقيمها بعد المعالجة.")}</span>}
      {!valid && <span role="alert" className="text-xs text-danger">{t("Use a whole number from 1 to 200.", "استخدم عددًا صحيحًا من ١ إلى ٢٠٠.")}</span>}
      {error && <span role="alert" className="basis-full text-xs text-danger">{error}</span>}
    </form>
  );
}
