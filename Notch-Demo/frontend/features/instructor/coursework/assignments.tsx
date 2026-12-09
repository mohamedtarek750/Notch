"use client";
import { useState } from "react";
import { Archive, Bell, Copy as CopyIcon, Eye, Pencil, Send, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, NativeSelect, TextInput, newId } from "@/features/instructor/portal/forms";
import { useInstructorPortal } from "@/features/instructor/portal/store";
import { assignmentKindLabels, type CourseAssignment } from "@/features/instructor/portal/data";
import { courses } from "@/features/student/portal/data";
import { useInstructor } from "@/features/instructor/portal/context";
import { Stat } from "@/features/instructor/analytics/ui";
import { DAY, aStatusLabel, nowMs, statusOf, type AExt, type AStatusKey } from "./data";
import { Confirm, Modal, iso16, toIso } from "./modal";
import { useWork } from "./store";
import { SubmissionsPanel } from "./submissions";
import { courseworkForCourse, filterCourseworkKind } from "./create-model";
import type { Cw } from "./use-coursework";

const tone = { draft: "neutral", scheduled: "progress", published: "success", closed: "warning", archived: "neutral" } as const;

export function useRows(cw: Cw) {
  const content = useInstructorPortal((s) => s.content);
  const { students } = useInstructor();
  useWork((s) => s.ext);
  const scoped = cw.scope.flatMap((course) => courseworkForCourse(content.assignments, course.id));
  return scoped.map((a) => {
    const e = cw.extOf(a.id, a);
    const subs = content.submissions.filter((s) => s.assignmentId === a.id);
    const submitted = subs.filter((s) => s.status !== "missing").length;
    const graded = subs.filter((s) => s.status === "graded").length;
    const course = courses.find((item) => item.id === a.courseId);
    const assigned = course?.sharedId ? students.filter((student) => student.enrolledCourseIds.includes(course.sharedId!)).length : 0;
    return { a, e, status: statusOf(a, e), assigned, submitted, graded, waiting: subs.filter((s) => s.status === "submitted").length };
  }).sort((x, y) => y.a.due.localeCompare(x.a.due));
}

export function Assignments({ cw, onCreate }: { cw: Cw; onCreate?: () => void }) {
  const { t, num, date, w, pick, archived } = cw;
  const upsert = useInstructorPortal((s) => s.upsert);
  const remove = useInstructorPortal((s) => s.remove);
  const all = useRows(cw);
  const [filter, setFilter] = useState("active");
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [publish, setPublish] = useState<string | null>(null);
  const [when, setWhen] = useState("");
  const [err, setErr] = useState("");
  const [arch, setArch] = useState<string | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const live = all.filter((r) => r.status !== "archived");
  const shown = filterCourseworkKind(all.filter((r) => (filter === "active" ? r.status !== "archived" : filter === "all" || r.status === filter) && (!q.trim() || `${pick(r.a.title)} ${pick(r.a.instructions)}`.toLowerCase().includes(q.trim().toLowerCase()))), kindFilter);
  const course = (id: string) => cw.assigned.find((c) => c.id === id)!;
  const duplicate = (a: CourseAssignment, e: AExt) => {
    const id = newId("as");
    upsert("assignments", { ...a, id, title: [`Copy of ${a.title[0]}`, `نسخة من ${a.title[1] || a.title[0]}`], status: "draft", archived: false, due: new Date(nowMs() + 7 * DAY).toISOString() });
    w.setExt(id, { ...e, scheduledFor: undefined, archived: false });
    w.say(t(`Duplicated as a draft: “Copy of ${a.title[0]}”.`, `تم النسخ كمسودة: «نسخة من ${a.title[1] || a.title[0]}».`));
  };
  const setStatus = (id: string, mode: "now" | "schedule" | "draft") => {
    const r = all.find((x) => x.a.id === id)!;
    if (mode === "schedule" && (!when || toIso(when) <= new Date(nowMs()).toISOString() || toIso(when) >= r.a.due)) { setErr(t("Pick a time after now and before the due date.", "اختر وقتًا بعد الآن وقبل تاريخ التسليم.")); return; }
    if (mode === "now" && new Date(r.a.due).getTime() <= nowMs()) { setErr(t("Cannot publish: the due date has passed. Edit the due date first.", "لا يمكن النشر: انقضى تاريخ التسليم. عدّل الموعد أولًا.")); return; }
    upsert("assignments", { ...r.a, status: mode === "now" ? "published" : "draft" });
    w.setExt(id, { scheduledFor: mode === "schedule" ? toIso(when) : undefined });
    w.say(mode === "now" ? t("Published.", "تم النشر.") : mode === "schedule" ? t("Scheduled for publication.", "تمت جدولة النشر.") : t("Moved back to draft.", "أُعيد إلى المسودة."));
    setPublish(null); setErr("");
  };
  const target = all.find((r) => r.a.id === publish);
  return (
    <div className="space-y-6">
      <section aria-label={t("Coursework summary", "ملخص الأعمال الدراسية")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Total coursework", "إجمالي الأعمال الدراسية")} value={num(live.length)} />
        <Stat label={t("Published", "المنشورة")} tone="success" value={num(live.filter((r) => r.status === "published").length)} />
        <Stat label={t("Drafts", "المسودات")} value={num(live.filter((r) => r.status === "draft").length)} />
        <Stat label={t("Pending grading", "بانتظار التصحيح")} tone={live.some((r) => r.waiting) ? "warning" : undefined} value={num(live.reduce((sum, r) => sum + r.waiting, 0))} />
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <TextInput aria-label={t("Search assignments", "البحث في الواجبات")} placeholder={t("Search assignments", "البحث في الواجبات")} className="max-w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        <NativeSelect aria-label={t("Filter by type", "تصفية حسب النوع")} className="w-auto" value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}><option value="all">{t("All coursework", "كل الأعمال الدراسية")}</option><option value="quiz">{t("Quizzes", "الاختبارات القصيرة")}</option><option value="assessment">{t("Assessments", "التقييمات")}</option><option value="assignment">{t("Assignments", "الواجبات")}</option></NativeSelect>
        <NativeSelect aria-label={t("Filter by status", "تصفية حسب الحالة")} className="w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="active">{t("Active", "النشطة")}</option><option value="all">{t("All, including archived", "الكل بما فيها المؤرشفة")}</option>{(Object.keys(aStatusLabel) as AStatusKey[]).map((k) => <option key={k} value={k}>{t(aStatusLabel[k])}</option>)}</NativeSelect>
      </div>
      {shown.length ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-start text-sm">
            <caption className="sr-only">{t("Assignments", "الواجبات")}</caption>
            <thead className="bg-muted/60"><tr>{[t("Assignment", "الواجب"), t("Course", "المقرر"), t("Due", "الموعد"), t("Marks", "الدرجات"), t("Assigned", "المكلّفون"), t("Submitted", "المسلَّم"), t("Graded", "المصحَّح"), t("Status", "الحالة"), t("Actions", "الإجراءات")].map((h) => <th key={h} scope="col" className="p-3 text-start font-medium text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>
              {shown.map(({ a, e, status, assigned, submitted, graded }) => (
                <tr key={a.id} className="border-t align-top">
                  <th scope="row" className="p-3 text-start font-medium"><button type="button" onClick={() => cw.setViewing(a.id)} className="rounded text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{pick(a.title)}</button><span className="mt-1 flex flex-wrap gap-1"><Badge tone="neutral">{t(assignmentKindLabels[a.kind])}</Badge>{e.concepts.length > 0 && <Badge tone="ai">{t(`${e.concepts.length} concepts`, `${num(e.concepts.length)} مفاهيم`)}</Badge>}</span></th>
                  <td className="whitespace-nowrap p-3">{course(a.courseId).code}</td>
                  <td className="whitespace-nowrap p-3">{date(a.due)}<span className="block text-xs text-muted-foreground">{date(a.due, { hour: "2-digit", minute: "2-digit" })}</span></td>
                  <td className="p-3 tabular-nums">{num(a.maxGrade)}</td>
                  <td className="p-3 tabular-nums">{assigned ? num(assigned) : "—"}</td>
                  <td className="p-3">{assigned ? <Progress value={submitted} max={assigned} label={t("Submission progress", "تقدم التسليم")} /> : <span aria-label={t("Roster data unavailable", "بيانات قائمة الطلاب غير متاحة")}>—</span>}</td>
                  <td className="p-3">{submitted ? <Progress value={graded} max={submitted} label={t("Grading progress", "تقدم التصحيح")} /> : <span aria-label={t("No submission data", "لا توجد بيانات تسليم")}>—</span>}</td>
                  <td className="p-3"><Badge tone={tone[status]}>{t(aStatusLabel[status])}</Badge>{status === "scheduled" && e.scheduledFor && <span className="mt-1 block text-xs text-muted-foreground">{date(e.scheduledFor)}</span>}</td>
                  <td className="p-3"><div className="flex flex-wrap gap-1">
                    <Button size="sm" onClick={() => cw.setViewing(a.id)}><Eye aria-hidden="true" />{t("Submissions", "التسليمات")}</Button>
                    <Button size="icon-sm" variant="outline" disabled={archived} onClick={() => w.openWizard(a.id)} aria-label={t(`Edit ${pick(a.title)}`, `تعديل ${pick(a.title)}`)} title={t("Edit", "تعديل")}><Pencil /></Button>
                    <Button size="icon-sm" variant="outline" disabled={archived} onClick={() => duplicate(a, e)} aria-label={t(`Duplicate ${pick(a.title)}`, `نسخ ${pick(a.title)}`)} title={t("Duplicate", "نسخ")}><CopyIcon /></Button>
                    {status !== "archived" && <Button size="icon-sm" variant="outline" disabled={archived} onClick={() => { setPublish(a.id); setWhen(e.scheduledFor ? iso16(e.scheduledFor) : ""); setErr(""); }} aria-label={t(`Publish or schedule ${pick(a.title)}`, `نشر أو جدولة ${pick(a.title)}`)} title={t("Publish / schedule", "نشر / جدولة")}><Send /></Button>}
                    {(status === "published") && <Button size="icon-sm" variant="outline" onClick={() => w.openCompose({ courseId: a.courseId, kind: "assignment", audience: { type: "course" }, title: `Reminder: ${a.title[0]} is due ${date(a.due)}`, body: `Please submit “${a.title[0]}” by ${date(a.due)}.` })} aria-label={t(`Send reminder for ${pick(a.title)}`, `إرسال تذكير بشأن ${pick(a.title)}`)} title={t("Send reminder", "إرسال تذكير")}><Bell /></Button>}
                    {status === "archived" ? <Button size="sm" variant="outline" onClick={() => { upsert("assignments", { ...a, archived: false }); w.setExt(a.id, { archived: false }); w.say(t("Restored from archive.", "تمت الاستعادة من الأرشيف.")); }}>{t("Restore", "استعادة")}</Button> : <Button size="icon-sm" variant="outline" disabled={archived} onClick={() => setArch(a.id)} aria-label={t(`Archive ${pick(a.title)}`, `أرشفة ${pick(a.title)}`)} title={t("Archive", "أرشفة")}><Archive /></Button>}
                    {status === "draft" && <Button size="icon-sm" variant="ghost" className="text-danger" onClick={() => setDel(a.id)} aria-label={t(`Delete ${pick(a.title)}`, `حذف ${pick(a.title)}`)} title={t("Delete", "حذف")}><Trash2 /></Button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : <EmptyState title={t(q ? "No search results" : kindFilter !== "all" ? "No coursework matches this filter" : "No coursework yet", q ? "لا توجد نتائج للبحث" : kindFilter !== "all" ? "لا توجد أعمال دراسية مطابقة" : "لا توجد أعمال دراسية بعد")} description={t(q || kindFilter !== "all" ? "Adjust the search or type filter." : "Create your first quiz, assessment, or assignment.", q || kindFilter !== "all" ? "عدّل البحث أو مرشح النوع." : "أنشئ أول اختبار أو تقييم أو واجب.")} action={onCreate && !q ? <Button onClick={onCreate}>{t("Create coursework", "إنشاء عمل دراسي")}</Button> : undefined} />}
      {cw.viewing && <SubmissionsPanel cw={cw} />}

      <Modal open={!!target} onOpenChange={(o) => !o && setPublish(null)} title={t("Publish or schedule", "نشر أو جدولة")} description={target ? pick(target.a.title) : ""}
        footer={target && <>{target.status !== "draft" && target.status !== "scheduled" ? <Button variant="outline" onClick={() => setStatus(target.a.id, "draft")}>{t("Unpublish (back to draft)", "إلغاء النشر (العودة إلى مسودة)")}</Button> : null}<Button variant="outline" onClick={() => setStatus(target.a.id, "schedule")}>{t("Schedule", "جدولة")}</Button><Button onClick={() => setStatus(target.a.id, "now")}>{t("Publish now", "نشر الآن")}</Button></>}>
        <label className="grid gap-1.5 text-sm font-medium">{t("Publish at", "النشر في")}<TextInput type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
        <p className="text-sm text-muted-foreground">{t("Choose “Publish now” to open it immediately, or pick a time and choose “Schedule”.", "اختر «نشر الآن» لفتحه فورًا، أو حدّد وقتًا واختر «جدولة».")}</p>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      </Modal>
      <Confirm open={!!arch} onOpenChange={(o) => !o && setArch(null)} title={t("Archive this assignment?", "أرشفة هذا الواجب؟")} description={t("Archived assignments disappear from the active list and from students. Submissions and grades are kept, and you can restore it later.", "تختفي الواجبات المؤرشفة من القائمة النشطة ومن الطلاب. تُحفظ التسليمات والدرجات ويمكنك الاستعادة لاحقًا.")} action={t("Archive", "أرشفة")} onConfirm={() => { if (arch) { const item = all.find((row) => row.a.id === arch)?.a; if (item) upsert("assignments", { ...item, archived: true }); w.setExt(arch, { archived: true }); w.say(t("Archived. Find it under “All, including archived”.", "تمت الأرشفة. ستجده ضمن «الكل بما فيها المؤرشفة».")); } setArch(null); }} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title={t("Delete this draft?", "حذف هذه المسودة؟")} description={t("The draft and its settings are removed permanently. This cannot be undone.", "تُحذف المسودة وإعداداتها نهائيًا. لا يمكن التراجع.")} action={t("Delete", "حذف")} onConfirm={() => { if (del) { remove("assignments", del); w.say(t("Draft deleted.", "تم حذف المسودة.")); } setDel(null); }} />
    </div>
  );
}

function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return <div className="w-28"><span className="text-xs tabular-nums">{value}/{max}</span><span role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></span></div>;
}
