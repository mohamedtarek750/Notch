"use client";

import Link from "next/link";
import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, FileUp, GripVertical, Plus, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Field as SharedField, NativeSelect, TextArea, TextInput, newId } from "@/features/instructor/portal/forms";
import { useInstructor } from "@/features/instructor/portal/context";
import { useInstructorPortal } from "@/features/instructor/portal/store";
import { assignmentKindLabels, type AssignmentKind, type Attachment, type CourseworkQuestion, type Copy, type CourseId } from "@/features/instructor/portal/data";
import { useInstructorLive } from "@/features/instructor/live/session";
import { LiveActivities } from "@/features/instructor/coursework/live-activities";
import type { ActivityKind } from "@/services/api-types";
import { concepts, diffLabel, typeLabel, type Bank, type Question } from "@/features/instructor/qbank/data";
import { useQb } from "@/features/instructor/qbank/store";
import { useWork } from "./store";
import { defaultExt, nowMs } from "./data";
import { TERMS } from "@/features/instructor/reports/data";
import { addBankReference, eligibleQuestions, liveCreateState, moveQuestion, totalQuestionMarks, validQuestionMarks } from "./create-model";

const steps = [["Basic information", "المعلومات الأساسية"], ["Content and questions", "المحتوى والأسئلة"], ["Settings", "الإعدادات"], ["Review and publish", "المراجعة والنشر"]] as const;
const questionTypes = ["Multiple choice", "True or false", "Short answer", "Essay"] as const;
const copy = (value: string): Copy => [value, value];
const qType = (q: Question) => q.type === "mcq" ? "Multiple choice" : q.type === "tf" ? "True or false" : q.type === "essay" ? "Essay" : q.type === "short" ? "Short answer" : q.type;
const fileSize = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode | ((props: { id: string }) => ReactNode) }) {
  const id = useId();
  const child = typeof children === "function" ? children({ id }) : isValidElement(children) ? cloneElement(children as ReactElement<{ id?: string }>, { id }) : children;
  return <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>{child}{hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}</div>;
}

export function CourseworkCreatePage({ courseId }: { courseId: string }) {
  const live = useInstructorLive();
  const params = useSearchParams();
  const requested = params.get("type");
  const initialKind: ActivityKind = requested === "quiz" ? "quiz" : requested === "assessment" ? "exam" : "assignment";
  const { t, assigned, language } = useInstructor();
  // Live mode reads the instructor's courses from the API; the demo list holds only the sample courses.
  const liveCourse = live?.courses.find((item) => item.id === courseId);
  const state = live ? liveCreateState(live.courses.map((item) => item.id), live.course?.id, courseId) : null;
  const select = live?.setCourseId;
  useEffect(() => { if (state === "selecting") select?.(courseId); }, [state, select, courseId]);
  const unavailable = <EmptyState title={t("Course not available", "المقرر غير متاح")} description={t("You do not have access to this course.", "ليس لديك صلاحية الوصول إلى هذا المقرر.")} />;
  if (live) {
    if (!liveCourse) return unavailable;
    if (state !== "ready") return <div className="h-96 animate-pulse rounded-xl bg-muted" aria-busy="true" />;
    return <LiveCreatePage courseId={liveCourse.id} courseTitle={liveCourse.title[language === "ar" ? "ar" : "en"]} initialKind={initialKind} />;
  }
  const course = assigned.find((item) => item.id === courseId);
  if (!course) return unavailable;
  return <DemoCreate key={course.id} courseId={course.id as CourseId} />;
}

function LiveCreatePage({ courseId, courseTitle, initialKind }: { courseId: string; courseTitle: string; initialKind: ActivityKind }) {
  const router = useRouter();
  const { t } = useInstructor();
  const returnToCoursework = `/instructor/courses/${encodeURIComponent(courseId)}/coursework`;
  const typeLabel = initialKind === "exam" ? t("Assessment", "تقييم") : initialKind === "quiz" ? t("Quiz", "اختبار قصير") : t("Assignment", "واجب");
  return <main className="min-w-0 space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold tracking-wider text-muted-foreground">{t("COURSEWORK", "الأعمال الدراسية")}</p><h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{t("Create", "إنشاء")} {typeLabel}</h1><p className="mt-2 text-sm text-muted-foreground">{courseTitle}</p></div><Button asChild variant="outline"><Link href={returnToCoursework}><ArrowLeft aria-hidden="true" />{t("Back to Coursework", "العودة إلى الأعمال الدراسية")}</Link></Button></header>
    <p role="status" className="rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-warning-ink">{t("Live Mode saves activity details to the official course API. The current API does not save question content, attached files, student submissions, or grades; these controls are not simulated here.", "يحفظ الوضع المباشر تفاصيل النشاط عبر واجهة المقرر الرسمية. لا تحفظ الواجهة الحالية محتوى الأسئلة أو الملفات المرفقة أو تسليمات الطلاب أو الدرجات؛ ولا تتم محاكاة هذه العمليات هنا.")}</p>
    <LiveActivities creating onCreated={() => router.replace(returnToCoursework)} initialKind={initialKind} />
  </main>;
}

function DemoCreate({ courseId }: { courseId: CourseId }) {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("type");
  const kind: AssignmentKind = requested === "quiz" || requested === "assessment" ? requested : "assignment";
  const { t, pick, language, assigned, content, date, num } = useInstructor();
  const course = assigned.find((item) => item.id === courseId)!;
  const upsert = useInstructorPortal((s) => s.upsert);
  const setExt = useWork((s) => s.setExt);
  const bankQuestions = useQb((s) => s.questions);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [due, setDue] = useState(() => new Date(nowMs() + 7 * 86400000).toISOString().slice(0, 16));
  const [available, setAvailable] = useState(() => new Date(nowMs()).toISOString().slice(0, 16));
  const [maxGrade, setMaxGrade] = useState(20);
  const [weight, setWeight] = useState(10);
  const [termId, setTermId] = useState("fall-2026");
  const [timeLimit, setTimeLimit] = useState(30);
  const [attempts, setAttempts] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [selected, setSelected] = useState<CourseworkQuestion[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const localUrls = useRef(new Map<string, string>());
  const [bank, setBank] = useState<Bank>(kind === "assessment" ? "exam" : "practice");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [difficulty, setDifficulty] = useState("all");
  const [conceptFilter, setConceptFilter] = useState("all");
  const [manualOpen, setManualOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [manualType, setManualType] = useState<(typeof questionTypes)[number]>("Multiple choice");
  const [manualText, setManualText] = useState("");
  const [manualMarks, setManualMarks] = useState(1);
  const [options, setOptions] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [manualAnswer, setManualAnswer] = useState("");
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => () => { for (const url of localUrls.current.values()) URL.revokeObjectURL(url); localUrls.current.clear(); }, []);

  const approved = useMemo(() => eligibleQuestions(bankQuestions).filter((q) => q.bank === bank && q.courseId === courseId), [bankQuestions, bank, courseId]);
  const pool = approved.filter((q) =>
    (typeFilter === "all" || q.type === typeFilter) &&
    (difficulty === "all" || q.difficulty === difficulty) &&
    (conceptFilter === "all" || q.conceptIds.includes(conceptFilter)) &&
    (!search.trim() || `${q.id} ${q.text[0]} ${q.text[1]}`.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const totalMarks = totalQuestionMarks(selected);
  const titleLabel = t(assignmentKindLabels[kind]);
  const returnToCoursework = `/instructor/courses/${courseId}/coursework`;
  const addQuestion = (q: Question) => {
    const item: CourseworkQuestion = { id: newId("cq"), source: "bank", sourceId: q.id, bank: q.bank, text: q.text, type: qType(q), marks: q.marks };
    setSelected((current) => addBankReference(current, item));
    setDirty(true);
  };
  const addManual = () => {
    if (!manualText.trim() || !validQuestionMarks(manualMarks) || (manualType === "Multiple choice" && (options.filter((item) => item.trim()).length < 2 || !options[correct]?.trim()))) {
      setError(t("Enter a question, valid marks, and at least two answer options for multiple choice.", "أدخل السؤال ودرجة صحيحة وخيارين على الأقل لسؤال الاختيار من متعدد."));
      return;
    }
    const choices = manualType === "True or false" ? ["True", "False"] : options.filter((item) => item.trim());
    const updated: CourseworkQuestion = { id: editingQuestionId ?? newId("manual"), source: "manual", text: copy(manualText.trim()), type: manualType, marks: manualMarks, ...(choices.length ? { options: choices.map(copy), answer: copy(choices[correct] ?? choices[0]) } : manualAnswer.trim() ? { answer: copy(manualAnswer.trim()) } : {}), ...(explanation.trim() ? { explanation: copy(explanation.trim()) } : {}) };
    setSelected((current) => editingQuestionId ? current.map((item) => item.id === editingQuestionId ? updated : item) : [...current, updated]);
    setEditingQuestionId(null); setManualText(""); setManualAnswer(""); setExplanation(""); setOptions(["", "", "", ""]); setCorrect(0); setManualType("Multiple choice"); setManualOpen(false); setError(""); setDirty(true);
  };
  const editManual = (question: CourseworkQuestion) => {
    const lang = language === "ar" ? 1 : 0;
    const type = questionTypes.find((item) => item === question.type) ?? "Short answer";
    const choices = question.options?.map((option) => option[lang]) ?? [];
    setEditingQuestionId(question.id); setManualType(type); setManualText(question.text[lang]); setManualMarks(question.marks); setOptions([...choices, "", "", ""].slice(0, 4)); setCorrect(Math.max(0, choices.findIndex((choice) => choice === question.answer?.[lang]))); setManualAnswer(question.answer?.[lang] ?? ""); setExplanation(question.explanation?.[lang] ?? ""); setManualOpen(true); setError("");
  };
  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const allowed = new Set(["pdf", "docx", "zip", "py", "ipynb", "png", "jpg", "jpeg"]);
    const next: Attachment[] = [];
    for (const file of Array.from(list)) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!allowed.has(ext) || file.size > 10 * 1024 * 1024) { setError(t(`${file.name} is not supported or exceeds 10 MB.`, `${file.name} غير مدعوم أو يتجاوز 10 ميغابايت.`)); continue; }
      if (!attachments.some((item) => item.name === file.name)) {
        next.push({ name: file.name, size: fileSize(file.size), source: "upload", temporary: true });
        const url = URL.createObjectURL(file);
        localUrls.current.set(file.name, url);
        setPreviews((current) => ({ ...current, [file.name]: url }));
      }
    }
    if (next.length) { setAttachments((current) => [...current, ...next]); setDirty(true); }
  };
  const toggleMaterial = (material: (typeof content.materials)[number]) => {
    const present = attachments.some((item) => item.materialId === material.id);
    setAttachments((current) => present ? current.filter((item) => item.materialId !== material.id) : [...current, { name: pick(material.title), size: material.fileName ? t("Course file", "ملف مقرر") : t("Course material", "مادة مقرر"), source: "material", materialId: material.id }]);
    setDirty(true);
  };
  const changeMarks = (id: string, value: number) => { setSelected((current) => current.map((item) => item.id === id ? { ...item, marks: validQuestionMarks(value) ? value : 1 } : item)); setDirty(true); };
  const next = () => {
    if (step === 0 && !title.trim()) { setError(t(`Enter a ${titleLabel.toLowerCase()} title.`, `أدخل عنوان ${titleLabel}.`)); return; }
    if (step === 0 && kind === "assignment" && !instructions.trim()) { setError(t("Add instructions for students before continuing.", "أضف تعليمات للطلاب قبل المتابعة.")); return; }
    if (step === 2) {
      if (!due || !available || new Date(due) <= new Date(available)) { setError(t("Set a due date after the availability date.", "حدد موعد تسليم بعد تاريخ الإتاحة.")); return; }
      if (!validQuestionMarks(selected.length ? totalMarks : maxGrade) || weight < 0 || weight > 100) { setError(t("Check total marks and course weight.", "راجع مجموع الدرجات ووزن المقرر.")); return; }
    }
    setError(""); setStep((current) => Math.min(3, current + 1));
  };
  const save = (publish: boolean) => {
    if (!title.trim()) { setStep(0); setError(t(`Enter a ${titleLabel.toLowerCase()} title.`, `أدخل عنوان ${titleLabel}.`)); return; }
    if (kind === "assignment" && !instructions.trim()) { setStep(0); setError(t("Add instructions for students before saving.", "أضف تعليمات للطلاب قبل الحفظ.")); return; }
    if (!due || !available || new Date(due) <= new Date(available) || !validQuestionMarks(selected.length ? totalMarks : maxGrade) || weight < 0 || weight > 100 || (kind !== "assignment" && (timeLimit < 1 || timeLimit > 600 || attempts < 1 || attempts > 5))) { setStep(2); setError(t("Check the availability, due date, total marks, and settings.", "راجع تاريخ الإتاحة وموعد التسليم ومجموع الدرجات والإعدادات.")); return; }
    if (publish && kind !== "assignment" && selected.length === 0) { setStep(1); setError(t("Add at least one question before publishing.", "أضف سؤالاً واحداً على الأقل قبل النشر.")); return; }
    const id = newId("as");
    const actualTotal = selected.length ? totalMarks : maxGrade;
    upsert("assignments", {
      id, courseId, kind, title: copy(title.trim()), description: copy(description.trim()), instructions: copy(instructions.trim()),
      due: new Date(due).toISOString(), availableFrom: new Date(available).toISOString(), maxGrade: actualTotal, weight, attachments, questions: selected, attempts,
      timeLimit: kind === "assignment" ? undefined : timeLimit, shuffleQuestions: kind === "assignment" ? undefined : shuffle,
      termId, status: publish ? "published" : "draft",
    });
    setExt(id, { ...defaultExt(), start: available, attempts, materialIds: attachments.flatMap((item) => item.materialId ? [item.materialId] : []), archived: false });
    setDirty(false);
    router.push(returnToCoursework);
  };
  const titleText = t(`Create ${titleLabel.toLowerCase()}`, `إنشاء ${titleLabel}`);
  const confirmLeave = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (dirty && !window.confirm(t("Leave without saving? Your changes on this page will be lost.", "هل تريد المغادرة دون حفظ؟ ستفقد التغييرات على هذه الصفحة."))) event.preventDefault();
  };
  const materials = content.materials.filter((material) => material.courseId === courseId);
  const manualQuestion = () => (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SharedField label={t("Question type", "نوع السؤال")}>{({ id }) => <NativeSelect id={id} value={manualType} onChange={(event) => setManualType(event.target.value as typeof manualType)}>{questionTypes.map((item) => <option key={item}>{t(item, item === "Multiple choice" ? "اختيار من متعدد" : item === "True or false" ? "صح أو خطأ" : item === "Short answer" ? "إجابة قصيرة" : "مقالي")}</option>)}</NativeSelect>}</SharedField>
        <SharedField label={t("Marks", "الدرجات")}>{({ id }) => <TextInput id={id} type="number" min={1} max={1000} value={manualMarks} onChange={(event) => setManualMarks(Number(event.target.value))} />}</SharedField>
      </div>
      <SharedField label={t("Question", "السؤال")}>{({ id }) => <TextArea id={id} value={manualText} onChange={(event) => setManualText(event.target.value)} rows={3} required />}</SharedField>
      {manualType === "Multiple choice" && <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium">{t("Answer options", "خيارات الإجابة")}</legend>{options.map((option, index) => <label key={index} className="flex items-center gap-2"><input type="radio" name="correct-option" checked={correct === index} onChange={() => setCorrect(index)} aria-label={t(`Mark option ${index + 1} as correct`, `تحديد الخيار ${index + 1} كإجابة صحيحة`)} /><TextInput value={option} placeholder={t(`Option ${index + 1}`, `الخيار ${index + 1}`)} onChange={(event) => setOptions((current) => current.map((value, i) => i === index ? event.target.value : value))} /></label>)}</fieldset>}
      {manualType === "True or false" && <label className="grid gap-1.5 text-sm font-medium"><span>{t("Correct answer", "الإجابة الصحيحة")}</span><NativeSelect value={options[correct] === "False" ? "False" : "True"} onChange={(event) => { setOptions(["True", "False"]); setCorrect(event.target.value === "True" ? 0 : 1); }}><option>True</option><option>False</option></NativeSelect></label>}
      {(manualType === "Short answer" || manualType === "Essay") && <SharedField label={t("Expected answer (optional)", "الإجابة المتوقعة (اختيارية)")}>{({ id }) => <TextArea id={id} rows={2} value={manualAnswer} onChange={(event) => setManualAnswer(event.target.value)} />}</SharedField>}
      <SharedField label={t("Explanation (optional)", "التفسير (اختياري)")}>{({ id }) => <TextArea id={id} rows={2} value={explanation} onChange={(event) => setExplanation(event.target.value)} />}</SharedField>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => { setManualOpen(false); setEditingQuestionId(null); }}>{t("Cancel", "إلغاء")}</Button><Button onClick={addManual}><Plus aria-hidden="true" />{t(editingQuestionId ? "Save question" : "Add question", editingQuestionId ? "حفظ السؤال" : "إضافة سؤال")}</Button></div>
    </Card>
  );

  return (
    <main className="min-w-0 space-y-6">
      <nav aria-label={t("Breadcrumb", "مسار التنقل")} className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><Link href="/instructor/courses" onClick={confirmLeave} className="hover:text-primary">{t("Courses", "المقررات")}</Link><span>/</span><Link href={`/instructor/courses/${courseId}`} onClick={confirmLeave} className="hover:text-primary">{t(course.title)}</Link><span>/</span><Link href={returnToCoursework} onClick={confirmLeave} className="hover:text-primary">{t("Coursework", "الأعمال الدراسية")}</Link><span>/</span><span className="text-foreground">{titleText}</span></nav>
      <header className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><p className="text-xs font-semibold tracking-wider text-muted-foreground">{t("COURSEWORK", "الأعمال الدراسية")}</p><h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{titleText}</h1><p className="mt-2 text-sm text-muted-foreground">{t(course.title)} · {course.code} · {t(assignmentKindLabels[kind])}</p></div><Button asChild variant="outline"><Link href={returnToCoursework} onClick={confirmLeave}><ArrowLeft aria-hidden="true" />{t("Back to Coursework", "العودة إلى الأعمال الدراسية")}</Link></Button></header>
      <ol aria-label={t("Creation steps", "خطوات الإنشاء")} className="grid grid-cols-2 gap-2 md:grid-cols-4">{steps.map((label, index) => <li key={label[0]} aria-current={step === index ? "step" : undefined} className={`rounded-xl border px-3 py-3 text-sm ${step === index ? "border-primary bg-secondary/50 text-primary" : index < step ? "border-success/40 bg-success-soft text-success-ink" : "bg-card text-muted-foreground"}`}><span className="me-2 inline-grid size-6 place-items-center rounded-full border text-xs">{index < step ? <Check className="size-3" /> : num(index + 1)}</span>{t(label[0], label[1])}</li>)}</ol>
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}

      {step === 0 && <Card className="space-y-5 p-5 sm:p-6"><div className="grid gap-4 lg:grid-cols-2"><Field label={t(`${titleLabel} title`, `عنوان ${titleLabel}`)}><TextInput required maxLength={120} value={title} onChange={(event) => { setTitle(event.target.value); setDirty(true); }} placeholder={t(`Enter ${titleLabel.toLowerCase()} title`, `أدخل عنوان ${titleLabel}`)} /></Field><Field label={t("Course", "المقرر")} hint={t("Course context is fixed for this creation flow.", "سياق المقرر ثابت في مسار الإنشاء هذا.")}><div className="flex h-11 items-center gap-2 rounded-lg border bg-muted/40 px-3 text-sm"><BookOpen className="size-4 text-primary" />{course.code} · {t(course.title)}</div></Field><Field label={t("Coursework type", "نوع العمل الدراسي")}><div className="flex h-11 items-center rounded-lg border bg-muted/40 px-3 text-sm">{t(assignmentKindLabels[kind])}</div></Field><Field label={t("Academic term", "الفصل الدراسي")}><NativeSelect value={termId} onChange={(event) => { setTermId(event.target.value); setDirty(true); }}>{TERMS.map((term) => <option key={term.id} value={term.id}>{t(term.label)}</option>)}</NativeSelect></Field></div><Field label={t("Description", "الوصف")}><TextArea rows={3} maxLength={1000} value={description} onChange={(event) => { setDescription(event.target.value); setDirty(true); }} /></Field><Field label={t("Instructions for students", "تعليمات للطلاب")}><TextArea rows={4} maxLength={4000} value={instructions} onChange={(event) => { setInstructions(event.target.value); setDirty(true); }} /></Field></Card>}

      {step === 1 && <div className="space-y-5"><div className="grid min-w-0 gap-5 xl:grid-cols-2"><Card className="min-w-0 space-y-4 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{t("Question Bank", "بنك الأسئلة")}</h2><p className="text-sm text-muted-foreground">{t("Only approved demo questions can be selected. Questions shown are fictional fixtures for this course.", "يمكن اختيار الأسئلة التجريبية المعتمدة فقط. بنوك الأسئلة عينات مشتركة للعرض التجريبي.")}</p></div><Badge tone="neutral">{num(approved.length)} {t("approved", "معتمدة")}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant={bank === "practice" ? "default" : "outline"} onClick={() => setBank("practice")}>{t("Practice", "تدريب")}</Button><Button size="sm" variant={bank === "exam" ? "default" : "outline"} onClick={() => setBank("exam")}>{t("Exam preparation", "التحضير للاختبار")}</Button></div><label className="relative block"><Search className="absolute start-3 top-3 size-4 text-muted-foreground" /><TextInput className="ps-9" aria-label={t("Search approved questions", "البحث في الأسئلة المعتمدة")} placeholder={t("Search questions", "ابحث عن سؤال")} value={search} onChange={(event) => setSearch(event.target.value)} /></label><div className="grid gap-2 sm:grid-cols-3"><NativeSelect aria-label={t("Filter by question type", "تصفية حسب نوع السؤال")} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">{t("All types", "كل الأنواع")}</option>{Array.from(new Set(approved.map((q) => q.type))).map((value) => <option key={value} value={value}>{t(typeLabel[value])}</option>)}</NativeSelect><NativeSelect aria-label={t("Filter by difficulty", "تصفية حسب الصعوبة")} value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="all">{t("All difficulty", "كل مستويات الصعوبة")}</option>{["easy", "medium", "hard"].map((value) => <option key={value} value={value}>{t(diffLabel[value as keyof typeof diffLabel])}</option>)}</NativeSelect><NativeSelect aria-label={t("Filter by concept", "تصفية حسب المفهوم")} value={conceptFilter} onChange={(event) => setConceptFilter(event.target.value)}><option value="all">{t("All concepts", "كل المفاهيم")}</option>{concepts.filter((item) => item.approved).map((item) => <option key={item.id} value={item.id}>{language === "ar" ? item.ar : item.en}</option>)}</NativeSelect></div><div className="max-h-[34rem] space-y-3 overflow-y-auto pe-1">{pool.length ? pool.map((question) => { const already = selected.some((item) => item.sourceId === question.id); return <article key={question.id} draggable={!already} onDragStart={() => setDragged(question.id)} onDragEnd={() => setDragged(null)} className={`rounded-xl border bg-background p-4 ${dragged === question.id ? "opacity-50" : ""}`}><div className="flex items-start gap-2"><GripVertical className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="text-sm font-medium leading-6" dir="auto">{question.text[language === "ar" ? 1 : 0] || question.text[0]}</p><div className="mt-2 flex flex-wrap gap-1.5"><Badge tone="neutral">{t(typeLabel[question.type])}</Badge><Badge tone="neutral">{t(diffLabel[question.difficulty])}</Badge><Badge tone="neutral">{question.bank === "practice" ? t("Practice", "تدريب") : t("Exam preparation", "التحضير للاختبار")}</Badge><span className="self-center text-xs text-muted-foreground">{num(question.marks)} {t("marks", "درجات")} · {question.conceptIds.map((id) => concepts.find((item) => item.id === id)?.[language === "ar" ? "ar" : "en"]).filter(Boolean).join(", ")}</span></div></div><Button size="sm" variant="outline" disabled={already} onClick={() => addQuestion(question)}><Plus aria-hidden="true" />{already ? t("Added", "أُضيف") : t("Add", "إضافة")}</Button></div></article>; }) : <EmptyState title={t("No matching approved questions", "لا توجد أسئلة معتمدة مطابقة")} description={t("Try another search or filter.", "جرّب بحثاً أو مرشحاً آخر.")} />}</div></Card>
          <Card className="min-w-0 space-y-4 p-4 sm:p-5" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (!dragged) return; const question = approved.find((item) => item.id === dragged); if (question) addQuestion(question); setDragged(null); }}><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{t("Selected questions", "الأسئلة المحددة")}</h2><p className="text-sm text-muted-foreground">{num(selected.length)} {t("questions", "أسئلة")} · {num(totalMarks)} {t("marks", "درجات")}</p></div><Button size="sm" variant="outline" onClick={() => setManualOpen((value) => !value)}><Plus aria-hidden="true" />{t("Create question", "إنشاء سؤال")}</Button></div>{manualOpen && manualQuestion()}{selected.length ? <ol className="space-y-3">{selected.map((question, index) => <li key={question.id} draggable onDragStart={() => setDragged(`selected:${question.id}`)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (dragged?.startsWith("selected:")) { const fromId = dragged.slice("selected:".length); const from = selected.findIndex((item) => item.id === fromId); const to = selected.findIndex((item) => item.id === question.id); if (from >= 0 && to >= 0 && from !== to) { const reordered = [...selected]; const [item] = reordered.splice(from, 1); reordered.splice(to, 0, item); setSelected(reordered); setDirty(true); } } else if (dragged) { const bankItem = approved.find((item) => item.id === dragged); if (bankItem) addQuestion(bankItem); } setDragged(null); }} className="rounded-xl border bg-background p-4"><div className="flex items-start gap-2"><GripVertical className="mt-1 size-4 shrink-0 text-muted-foreground" aria-label={t("Drag to reorder", "اسحب لإعادة الترتيب")} /><div className="min-w-0 flex-1"><p className="text-xs font-medium text-muted-foreground">{t("Question", "السؤال")} {num(index + 1)} · {t(question.source === "bank" ? "Question Bank" : "Manual", question.source === "bank" ? "بنك الأسئلة" : "يدوي")}</p><p className="mt-1 text-sm leading-6" dir="auto">{pick(question.text)}</p><div className="mt-2 flex flex-wrap items-center gap-2"><Badge tone="neutral">{question.type}</Badge><Field label={t("Marks", "الدرجات")}><TextInput aria-label={t(`Marks for question ${index + 1}`, `درجات السؤال ${index + 1}`)} className="h-9 w-24" type="number" min={1} max={1000} value={question.marks} onChange={(event) => changeMarks(question.id, Number(event.target.value))} /></Field></div></div><div className="flex shrink-0 flex-col gap-1">{question.source === "manual" && <Button size="sm" variant="outline" onClick={() => editManual(question)}>{t("Edit", "تحرير")}</Button>}<Button size="icon-sm" variant="ghost" disabled={index === 0} aria-label={t("Move up", "تحريك لأعلى")} onClick={() => { setSelected((items) => moveQuestion(items, question.id, -1)); setDirty(true); }}><ArrowUp /></Button><Button size="icon-sm" variant="ghost" disabled={index === selected.length - 1} aria-label={t("Move down", "تحريك لأسفل")} onClick={() => { setSelected((items) => moveQuestion(items, question.id, 1)); setDirty(true); }}><ArrowDown /></Button><Button size="icon-sm" variant="ghost" aria-label={t("Remove question", "إزالة السؤال")} onClick={() => { setSelected((items) => items.filter((item) => item.id !== question.id)); setDirty(true); }}><Trash2 /></Button></div></div></li>)}</ol> : <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{t("Add approved questions or create manual questions. You can combine both sources.", "أضف أسئلة معتمدة أو أنشئ أسئلة يدوية. يمكنك الجمع بين المصدرين.")}</div>}</Card></div>
        <Card className="space-y-4 p-4 sm:p-5"><div><h2 className="font-semibold">{t("Supporting materials", "المواد المساندة")}</h2><p className="text-sm text-muted-foreground">{t("Attach files or materials already available in this course.", "أرفق ملفات أو مواد متاحة بالفعل في هذا المقرر.")}</p></div><label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/30 p-6 text-center hover:border-primary/50"><FileUp className="size-6 text-primary" /><span className="text-sm font-medium">{t("Choose files to attach", "اختر ملفات لإرفاقها")}</span><span className="text-xs text-muted-foreground">{t("PDF, DOCX, ZIP, PY, IPYNB, PNG/JPG · up to 10 MB", "PDF وDOCX وZIP وPY وIPYNB وPNG/JPG · حتى 10 ميغابايت")}</span><input type="file" multiple accept=".pdf,.docx,.zip,.py,.ipynb,.png,.jpg,.jpeg" className="sr-only" onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ""; }} /></label><p className="text-xs text-muted-foreground">{t("Demo files are local selections only. Their names are saved; file bytes are not uploaded or stored.", "ملفات العرض التجريبي اختيارات محلية فقط. يُحفظ الاسم ولا تُرفع محتويات الملف أو تُخزّن.")}</p>{materials.length > 0 && <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium">{t("Select course materials", "اختر مواد المقرر")}</legend>{materials.map((material) => <label key={material.id} className="flex min-w-0 items-start gap-2 rounded-lg border p-3 text-sm"><input type="checkbox" checked={attachments.some((item) => item.materialId === material.id)} onChange={() => toggleMaterial(material)} className="mt-1 accent-primary" /><span className="min-w-0"><span className="block truncate font-medium">{pick(material.title)}</span><span className="text-xs text-muted-foreground">{material.fileName ?? t("Course material", "مادة مقرر")}</span></span></label>)}</fieldset>}<ul className="space-y-2">{attachments.map((attachment) => {
          const material = attachment.materialId ? materials.find((item) => item.id === attachment.materialId) : undefined;
          const preview = previews[attachment.name] ?? material?.url;
          return <li key={attachment.materialId ?? attachment.name} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span className="min-w-0 truncate">{preview ? <a href={preview} target="_blank" rel="noreferrer" className="font-medium text-primary underline">{attachment.name}</a> : attachment.name}<span className="ms-2 text-xs text-muted-foreground">{attachment.source === "material" ? t("Course material", "مادة مقرر") : t("Temporary local file", "ملف محلي مؤقت")} · {attachment.size}</span></span><Button size="icon-sm" variant="ghost" aria-label={t("Remove attachment", "إزالة المرفق")} onClick={() => { const url = localUrls.current.get(attachment.name); if (url) { URL.revokeObjectURL(url); localUrls.current.delete(attachment.name); setPreviews((items) => { const next = { ...items }; delete next[attachment.name]; return next; }); } setAttachments((items) => items.filter((item) => item !== attachment)); }}><Trash2 /></Button></li>;
        })}</ul></Card></div>}

      {step === 2 && <Card className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6"><Field label={t("Available from", "متاح من")}><TextInput type="datetime-local" value={available} onChange={(event) => { setAvailable(event.target.value); setDirty(true); }} /></Field><Field label={t("Due date", "موعد التسليم")}><TextInput type="datetime-local" value={due} onChange={(event) => { setDue(event.target.value); setDirty(true); }} /></Field><Field label={t("Total marks", "مجموع الدرجات")} hint={selected.length ? t("Calculated from selected questions.", "محسوب من الأسئلة المحددة.") : t("For assignments without structured questions.", "للواجبات من دون أسئلة منظمة.")}><TextInput type="number" min={1} max={1000} value={selected.length ? totalMarks : maxGrade} disabled={selected.length > 0} onChange={(event) => setMaxGrade(Number(event.target.value))} /></Field><Field label={t("Course grade weight (%)", "وزن الدرجة في المقرر (%)")}><TextInput type="number" min={0} max={100} value={weight} onChange={(event) => { setWeight(Number(event.target.value)); setDirty(true); }} /></Field>{kind !== "assignment" && <><Field label={t("Time limit (minutes)", "الوقت المحدد (بالدقائق)")}><TextInput type="number" min={1} max={600} value={timeLimit} onChange={(event) => { setTimeLimit(Number(event.target.value)); setDirty(true); }} /></Field><Field label={t("Allowed attempts", "المحاولات المسموحة")}><NativeSelect value={attempts} onChange={(event) => { setAttempts(Number(event.target.value)); setDirty(true); }}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{num(n)}</option>)}</NativeSelect></Field><label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={shuffle} onChange={(event) => { setShuffle(event.target.checked); setDirty(true); }} className="accent-primary" />{t("Shuffle question order", "خلط ترتيب الأسئلة")}</label></>}</Card>}

      {step === 3 && <Card className="space-y-5 p-5 sm:p-6"><h2 className="text-lg font-semibold">{t("Review and publish", "المراجعة والنشر")}</h2><dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">{t("Title", "العنوان")}</dt><dd className="font-medium">{title || "—"}</dd></div><div><dt className="text-xs text-muted-foreground">{t("Type and course", "النوع والمقرر")}</dt><dd>{t(assignmentKindLabels[kind])} · {course.code} · {t(course.title)}</dd></div><div><dt className="text-xs text-muted-foreground">{t("Description", "الوصف")}</dt><dd className="whitespace-pre-wrap">{description || "—"}</dd></div><div><dt className="text-xs text-muted-foreground">{t("Instructions", "التعليمات")}</dt><dd className="whitespace-pre-wrap">{instructions || "—"}</dd></div><div><dt className="text-xs text-muted-foreground">{t("Question count and marks", "عدد الأسئلة والدرجات")}</dt><dd>{num(selected.length)} · {num(selected.length ? totalMarks : maxGrade)}</dd></div><div><dt className="text-xs text-muted-foreground">{t("Availability and due", "الإتاحة والتسليم")}</dt><dd>{date(new Date(available).toISOString())} → {date(new Date(due).toISOString())}</dd></div></dl>{selected.length > 0 && <ol className="list-decimal space-y-2 ps-5">{selected.map((item) => <li key={item.id} className="text-sm" dir="auto">{pick(item.text)} · {item.marks} {t("marks", "درجات")}</li>)}</ol>}<ul className="flex flex-wrap gap-2">{attachments.map((item) => <li key={item.materialId ?? item.name}><Badge tone="neutral">{item.name} · {item.source === "material" ? t("Course material", "مادة مقرر") : t("Temporary file", "ملف مؤقت")}</Badge></li>)}</ul>{kind === "assessment" && <p className="rounded-lg bg-secondary/50 p-3 text-sm text-muted-foreground">{t("The existing Assessment Center remains available for managing assessment drafts.", "يظل مركز التقييم متاحاً لإدارة مسودات التقييم.")} <Link className="text-primary underline" href={`/instructor/assessments?course=${encodeURIComponent(courseId)}`}>{t("Open Assessment Center", "افتح مركز التقييم")}</Link></p>}</Card>}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><p className="text-sm text-muted-foreground">{t("Step", "الخطوة")} {num(step + 1)} {t("of", "من")} 4</p><div className="flex flex-wrap gap-2">{step > 0 && <Button variant="outline" onClick={() => { setError(""); setStep((current) => current - 1); }}>{t("Back", "رجوع")}</Button>}{step < 3 ? <Button onClick={next}>{t("Continue", "متابعة")}</Button> : <><Button variant="outline" onClick={() => save(false)}>{t("Save draft", "حفظ كمسودة")}</Button><Button onClick={() => save(true)}>{t("Publish", "نشر")}</Button></>}</div></footer>
    </main>
  );
}
