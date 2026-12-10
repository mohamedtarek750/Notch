"use client";
// Live mode, Assignments tab: the course's academic activities from the Notch backend.
// Only what the server stores is shown or edited; submissions, marks and rubrics arrive in later increments.
import { useCallback, useEffect, useState } from "react";
import { Archive, Pencil, Plus, Send, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Field, NativeSelect, Status, TextArea, TextInput } from "@/features/instructor/portal/forms";
import { useInstructor } from "@/features/instructor/portal/context";
import { Stat } from "@/features/instructor/analytics/ui";
import { DataChip } from "@/features/instructor/live/topbar";
import { useRequiredLive } from "@/features/instructor/live/session";
import { apiErrorText, instructorApi } from "@/features/instructor/live/instructor-api";
import { ApiError } from "@/services/api-client";
import type { Activity, ActivityDelivery, ActivityKind, AssistanceMode } from "@/services/api-types";
import { Confirm, Modal, checkbox } from "./modal";
import {
  DELIVERIES, KINDS, blankForm, formOf, problems, toInput, withKind, type ActivityForm, type FormProblem,
} from "./live-activity-model";

const KIND: Record<ActivityKind, [string, string]> = {
  assignment: ["Assignment", "واجب"], quiz: ["Quiz", "اختبار قصير"], exam: ["Assessment", "تقييم"], practical: ["Practical", "عملي"],
};
const DELIVERY: Record<ActivityDelivery, [string, string]> = {
  file_submission: ["File submission", "تسليم ملف"], online_attempt: ["Online attempt", "محاولة إلكترونية"], offline: ["In class or on paper", "داخل القاعة أو ورقيًا"],
};
const ASSISTANCE: Record<AssistanceMode, [string, string]> = {
  standard: ["Standard: the tutor helps as usual", "عادي: يساعد المساعد كالمعتاد"],
  guided: ["Guided: hints only, no full answers", "موجَّه: تلميحات فقط دون إجابات كاملة"],
  strict: ["Strict: no AI help while it is open", "صارم: لا مساعدة ذكية أثناء إتاحته"],
};
const STATUS: Record<Activity["status"], [string, string]> = { draft: ["Draft", "مسودة"], published: ["Published", "منشور"], archived: ["Archived", "مؤرشف"] };
const TONE = { draft: "neutral", published: "success", archived: "neutral" } as const;
const PROBLEM: Record<FormProblem, [string, string]> = {
  title: ["Add the title in English and Arabic.", "أضف العنوان بالإنجليزية والعربية."],
  due: ["Set the due date.", "حدّد موعد التسليم."],
  opens_after_due: ["The activity must open before it is due.", "يجب أن يُتاح النشاط قبل موعد التسليم."],
  closes_before_due: ["The closing time cannot be before the due date.", "لا يمكن أن يكون موعد الإغلاق قبل موعد التسليم."],
  time_limit: ["The time limit must be 1–600 minutes.", "يجب أن يكون الوقت المحدد بين ١ و٦٠٠ دقيقة."],
  attempt_limit: ["Attempts must be 1–20.", "يجب أن يكون عدد المحاولات بين ١ و٢٠."],
};
type Filter = "active" | "all" | "draft" | "published" | "archived";

export function LiveActivities({ creating, onCreated, initialKind = "assignment" }: { creating: boolean; onCreated: () => void; initialKind?: ActivityKind }) {
  const { t, date, num, language } = useInstructor();
  const { course } = useRequiredLive();
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<Filter>("active");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Activity | "new" | null>(null);
  const [publishing, setPublishing] = useState<Activity | null>(null);
  const [archiving, setArchiving] = useState<Activity | null>(null);
  const courseId = course?.id ?? "";
  const pick = (value: { en: string; ar: string }) => (language === "ar" ? value.ar || value.en : value.en || value.ar);

  const load = useCallback(() => {
    if (!courseId) return () => {};
    let cancelled = false;
    instructorApi.activities(courseId)
      .then(items => { if (!cancelled) { setRows(items); setLoadedAt(Date.now()); setError(""); } })
      .catch(e => { if (!cancelled) setError(apiErrorText(e)); });
    return () => { cancelled = true; };
  }, [courseId]);
  useEffect(() => load(), [load]);
  // The page header can ask for a new activity; closing the editor clears that request.
  const current = editing ?? (creating ? "new" : null);
  const closeEditor = () => { setEditing(null); onCreated(); };

  const run = async (action: () => Promise<Activity>, done: string) => {
    try {
      const saved = await action();
      setRows(list => list?.map(row => (row.id === saved.id ? saved : row)) ?? [saved]);
      setNotice(done);
      setError("");
    } catch (e) { setError(apiErrorText(e)); }
  };

  if (!course) return <EmptyState title={t("No courses assigned", "لا توجد مقررات مسندة")} description={t("Activities appear once you teach a course.", "تظهر الأنشطة عندما تدرّس مقررًا.")} />;
  const all = rows ?? [];
  const live = all.filter(row => row.status !== "archived");
  const soon = live.filter(row => row.status === "published" && row.due_at && new Date(row.due_at).getTime() - loadedAt <= 7 * 864e5 && new Date(row.due_at).getTime() > loadedAt);
  const shown = all
    .filter(row => (filter === "active" ? row.status !== "archived" : filter === "all" || row.status === filter))
    .filter(row => !query.trim() || pick(row.title).toLowerCase().includes(query.trim().toLowerCase()));
  const when = (iso: string | null) => (iso ? `${date(iso)} · ${date(iso, { hour: "2-digit", minute: "2-digit", hour12: false })}` : "—");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3"><DataChip kind="real" /><span className="text-sm text-muted-foreground">{t("Published activities appear in your students' academic planner.", "تظهر الأنشطة المنشورة في المخطط الأكاديمي لطلابك.")}</span></div>
      <section aria-label={t("Activity overview", "نظرة عامة على الأنشطة")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Activities", "الأنشطة")} value={num(live.length)} note={t(`${all.length - live.length} archived`, `${num(all.length - live.length)} مؤرشف`)} />
        <Stat label={t("Published", "المنشورة")} tone="success" value={num(live.filter(row => row.status === "published").length)} />
        <Stat label={t("Drafts", "المسودات")} value={num(live.filter(row => row.status === "draft").length)} />
        <Stat label={t("Due within 7 days", "مواعيد خلال ٧ أيام")} tone={soon.length ? "warning" : undefined} value={num(soon.length)} />
      </section>
      <div role="status" aria-live="polite" className="min-h-5">{notice && <Status message={notice} />}</div>
      {error && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <TextInput aria-label={t("Search activities", "البحث في الأنشطة")} placeholder={t("Search activities", "البحث في الأنشطة")} className="max-w-64" value={query} onChange={e => setQuery(e.target.value)} />
        <NativeSelect aria-label={t("Filter by status", "التصفية حسب الحالة")} className="w-auto" value={filter} onChange={e => setFilter(e.target.value as Filter)}>
          <option value="active">{t("Active (not archived)", "النشطة (غير المؤرشفة)")}</option>
          <option value="all">{t("All, including archived", "الكل بما فيها المؤرشفة")}</option>
          {(["draft", "published", "archived"] as const).map(s => <option key={s} value={s}>{t(...STATUS[s])}</option>)}
        </NativeSelect>
        <Button className="ms-auto" onClick={() => setEditing("new")}><Plus aria-hidden="true" />{t("Create assignment", "إنشاء واجب")}</Button>
      </div>
      {rows === null && !error ? <div aria-busy="true" className="h-48 animate-pulse rounded-xl bg-muted" /> : shown.length ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-start text-sm">
            <caption className="sr-only">{t("Activities", "الأنشطة")}</caption>
            <thead className="bg-muted/60"><tr>{[t("Activity", "النشاط"), t("Delivery", "طريقة التسليم"), t("Due", "الموعد"), t("Late until", "يُقبل المتأخر حتى"), t("AI assistance", "المساعدة الذكية"), t("Status", "الحالة"), t("Actions", "الإجراءات")].map(h => <th key={h} scope="col" className="p-3 text-start font-medium text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>
              {shown.map(row => {
                const lateUntil = row.closes_at && row.due_at && row.closes_at > row.due_at ? row.closes_at : null;
                return (
                  <tr key={row.id} className="border-t align-top">
                    <th scope="row" className="p-3 text-start font-medium">{pick(row.title)}<span className="mt-1 flex flex-wrap gap-1"><Badge tone="neutral">{t(...KIND[row.kind])}</Badge>{row.policy_version > 1 && <Badge tone="outline">{t(`Policy v${row.policy_version}`, `السياسة ${num(row.policy_version)}`)}</Badge>}</span></th>
                    <td className="p-3">{t(...DELIVERY[row.delivery])}{row.time_limit_minutes && <span className="block text-xs text-muted-foreground">{t(`${row.time_limit_minutes} min`, `${num(row.time_limit_minutes)} دقيقة`)}</span>}</td>
                    <td className="whitespace-nowrap p-3">{when(row.due_at)}</td>
                    <td className="whitespace-nowrap p-3">{row.delivery === "offline" ? "—" : lateUntil ? when(lateUntil) : t("No late work", "لا يُقبل متأخر")}</td>
                    <td className="p-3">{t(...ASSISTANCE[row.assistance_mode]).split(":")[0]}</td>
                    <td className="p-3"><Badge tone={TONE[row.status]}>{t(...STATUS[row.status])}</Badge></td>
                    <td className="p-3"><div className="flex flex-wrap gap-1">
                      {row.status !== "archived" && <Button size="icon-sm" variant="outline" onClick={() => setEditing(row)} aria-label={t(`Edit ${pick(row.title)}`, `تعديل ${pick(row.title)}`)} title={t("Edit", "تعديل")}><Pencil /></Button>}
                      {row.status === "draft" && course.can_publish && <Button size="icon-sm" variant="outline" onClick={() => setPublishing(row)} aria-label={t(`Publish ${pick(row.title)}`, `نشر ${pick(row.title)}`)} title={t("Publish", "نشر")}><Send /></Button>}
                      {row.status === "published" && course.can_publish && <Button size="icon-sm" variant="outline" onClick={() => run(() => instructorApi.unpublishActivity(courseId, row.id), t("Moved back to draft.", "أُعيد إلى مسودة."))} aria-label={t(`Unpublish ${pick(row.title)}`, `إلغاء نشر ${pick(row.title)}`)} title={t("Unpublish", "إلغاء النشر")}><Undo2 /></Button>}
                      {row.status !== "archived" && course.can_publish && <Button size="icon-sm" variant="outline" onClick={() => setArchiving(row)} aria-label={t(`Archive ${pick(row.title)}`, `أرشفة ${pick(row.title)}`)} title={t("Archive", "أرشفة")}><Archive /></Button>}
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : <EmptyState title={t("No activities", "لا توجد أنشطة")} description={all.length ? t("No activity matches these filters.", "لا نشاط يطابق هذه المرشحات.") : t("Create your first assignment, quiz or exam to get started.", "أنشئ أول واجب أو اختبار أو امتحان للبدء.")} action={<Button onClick={() => setEditing("new")}>{t("Create assignment", "إنشاء واجب")}</Button>} />}

      {current && <ActivityEditor key={current === "new" ? `new:${initialKind}` : current.id} courseId={courseId} activity={current === "new" ? null : current} initialKind={initialKind}
        onClose={closeEditor}
        onSaved={(saved, created) => { setRows(list => (created ? [...(list ?? []), saved] : (list ?? []).map(row => (row.id === saved.id ? saved : row)))); setNotice(created ? t("Saved as a draft.", "تم الحفظ كمسودة.") : t("Changes saved.", "تم حفظ التغييرات.")); closeEditor(); }} />}
      <Modal open={!!publishing} onOpenChange={o => !o && setPublishing(null)} title={t("Publish this activity?", "نشر هذا النشاط؟")} description={publishing ? pick(publishing.title) : ""}
        footer={<><Button variant="outline" onClick={() => setPublishing(null)}>{t("Cancel", "إلغاء")}</Button><Button onClick={() => { const row = publishing!; setPublishing(null); run(() => instructorApi.publishActivity(courseId, row.id), t("Published. Students see it in their planner.", "تم النشر. يراه الطلاب في مخططهم.")); }}>{t("Confirm policy and publish", "تأكيد السياسة والنشر")}</Button></>}>
        {publishing && <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">{t("Due", "الموعد")}</dt><dd>{when(publishing.due_at)}</dd>
          <dt className="text-muted-foreground">{t("Late work", "التسليم المتأخر")}</dt><dd>{publishing.closes_at && publishing.due_at && publishing.closes_at > publishing.due_at ? t(`Accepted and flagged until ${when(publishing.closes_at)}`, `يُقبل ويُوسم بالتأخير حتى ${when(publishing.closes_at)}`) : t("Not accepted", "لا يُقبل")}</dd>
          <dt className="text-muted-foreground">{t("AI assistance", "المساعدة الذكية")}</dt><dd>{t(...ASSISTANCE[publishing.assistance_mode])}{publishing.assistance_scope === "all_courses" && t(" (in every course during a timed attempt)", " (في كل المقررات أثناء المحاولة المؤقتة)")}</dd>
        </dl>}
        {publishing && !publishing.due_at && <p role="alert" className="text-sm text-danger">{t("Set a due date before publishing.", "حدّد موعد التسليم قبل النشر.")}</p>}
      </Modal>
      <Confirm open={!!archiving} onOpenChange={o => !o && setArchiving(null)} title={t("Archive this activity?", "أرشفة هذا النشاط؟")}
        description={t("Archived activities disappear from students' planners and cannot be edited or published again.", "تختفي الأنشطة المؤرشفة من مخططات الطلاب ولا يمكن تعديلها أو نشرها مرة أخرى.")}
        action={t("Archive", "أرشفة")} onConfirm={() => { const row = archiving!; setArchiving(null); run(() => instructorApi.archiveActivity(courseId, row.id), t("Archived.", "تمت الأرشفة.")); }} />
    </div>
  );
}

function ActivityEditor({ courseId, activity, initialKind, onClose, onSaved }: { courseId: string; activity: Activity | null; initialKind: ActivityKind; onClose: () => void; onSaved: (saved: Activity, created: boolean) => void }) {
  const { t } = useInstructor();
  const [form, setForm] = useState<ActivityForm>(() => (activity ? formOf(activity) : blankForm(initialKind)));
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const published = activity?.status === "published";
  const set = (patch: Partial<ActivityForm>) => setForm(f => ({ ...f, ...patch }));
  const online = form.delivery === "online_attempt";

  const save = async () => {
    const found = problems(form);
    setErrors(found.map(p => t(...PROBLEM[p])));
    if (found.length) return;
    setSaving(true);
    try {
      const input = toInput(form, published);
      const saved = activity
        ? await instructorApi.updateActivity(courseId, activity.id, { ...input, ...(published ? { policy_confirmed: confirmed } : {}) })
        : await instructorApi.createActivity(courseId, input);
      onSaved(saved, !activity);
    } catch (e) {
      setErrors([e instanceof ApiError && e.code === "policy_confirmation_required"
        ? t("These changes affect a published activity's rules. Tick the confirmation to apply them.", "تغيّر هذه التعديلات قواعد نشاط منشور. حدّد خانة التأكيد لتطبيقها.")
        : apiErrorText(e)]);
    } finally { setSaving(false); }
  };

  return (
    <Modal open onOpenChange={o => !o && onClose()} size="xl" title={activity ? t("Edit activity", "تعديل النشاط") : t("Create", "إنشاء") + " " + t(...KIND[form.kind])}
      description={t("All times are in Cairo time.", "جميع الأوقات بتوقيت القاهرة.")}
      footer={<><Button variant="outline" onClick={onClose}>{t("Cancel", "إلغاء")}</Button><Button disabled={saving} onClick={save}>{activity ? t("Save changes", "حفظ التغييرات") : t("Save as draft", "حفظ كمسودة")}</Button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t("Title (English)", "العنوان (بالإنجليزية)")}>{({ id }) => <TextInput id={id} dir="ltr" maxLength={200} value={form.titleEn} onChange={e => set({ titleEn: e.target.value })} />}</Field>
        <Field label={t("Title (Arabic)", "العنوان (بالعربية)")}>{({ id }) => <TextInput id={id} dir="rtl" maxLength={200} value={form.titleAr} onChange={e => set({ titleAr: e.target.value })} />}</Field>
        <Field label={t("Type", "النوع")} hint={published ? t("Unpublish to change the type or delivery.", "ألغِ النشر لتغيير النوع أو طريقة التسليم.") : undefined}>{({ id, describedBy }) => <NativeSelect id={id} aria-describedby={describedBy} disabled={published} value={form.kind} onChange={e => setForm(f => withKind(f, e.target.value as ActivityKind))}>{KINDS.map(k => <option key={k} value={k}>{t(...KIND[k])}</option>)}</NativeSelect>}</Field>
        <Field label={t("Delivery", "طريقة التسليم")}>{({ id }) => <NativeSelect id={id} disabled={published} value={form.delivery} onChange={e => set({ delivery: e.target.value as ActivityDelivery })}>{DELIVERIES[form.kind].map(d => <option key={d} value={d}>{t(...DELIVERY[d])}</option>)}</NativeSelect>}</Field>
        {form.kind === "exam" && <Field label={t("Exam type", "نوع الامتحان")}>{({ id }) => <NativeSelect id={id} value={form.examType} onChange={e => set({ examType: e.target.value as ActivityForm["examType"] })}><option value="midterm">{t("Midterm", "منتصف الفصل")}</option><option value="final">{t("Final", "نهائي")}</option><option value="other">{t("Other", "آخر")}</option></NativeSelect>}</Field>}
        <Field label={t("Instructions (English)", "التعليمات (بالإنجليزية)")} className="md:col-span-2">{({ id }) => <TextArea id={id} dir="ltr" rows={3} maxLength={8000} value={form.instructionsEn} onChange={e => set({ instructionsEn: e.target.value })} />}</Field>
        <Field label={t("Instructions (Arabic)", "التعليمات (بالعربية)")} className="md:col-span-2">{({ id }) => <TextArea id={id} dir="rtl" rows={3} maxLength={8000} value={form.instructionsAr} onChange={e => set({ instructionsAr: e.target.value })} />}</Field>
        <Field label={t("Opens (optional)", "يُتاح من (اختياري)")} hint={t("Empty: available once published.", "فارغ: يُتاح فور النشر.")}>{({ id, describedBy }) => <TextInput id={id} aria-describedby={describedBy} type="datetime-local" value={form.opens} onChange={e => set({ opens: e.target.value })} />}</Field>
        <Field label={form.delivery === "offline" ? t("Date and time", "التاريخ والوقت") : t("Due", "موعد التسليم")}>{({ id }) => <TextInput id={id} type="datetime-local" value={form.due} onChange={e => set({ due: e.target.value })} />}</Field>
        {form.delivery !== "offline" && <Field label={t("Accept late work until (optional)", "قبول المتأخر حتى (اختياري)")} hint={t("Late work is flagged, with no automatic penalty. Empty: nothing after the due date.", "يُوسم المتأخر دون خصم تلقائي. فارغ: لا يُقبل شيء بعد الموعد.")}>{({ id, describedBy }) => <TextInput id={id} aria-describedby={describedBy} type="datetime-local" value={form.closes} onChange={e => set({ closes: e.target.value })} />}</Field>}
        {online && <>
          <Field label={t("Time limit in minutes (optional)", "الوقت المحدد بالدقائق (اختياري)")}>{({ id }) => <TextInput id={id} type="number" min={1} max={600} value={form.timeLimit} onChange={e => set({ timeLimit: e.target.value })} />}</Field>
          <Field label={t("Attempts", "عدد المحاولات")}>{({ id }) => <TextInput id={id} type="number" min={1} max={20} value={form.attemptLimit} onChange={e => set({ attemptLimit: e.target.value })} />}</Field>
          <Field label={t("Question navigation", "التنقل بين الأسئلة")}>{({ id }) => <NativeSelect id={id} value={form.navigation} onChange={e => set({ navigation: e.target.value as ActivityForm["navigation"] })}><option value="free">{t("Free", "حر")}</option><option value="sequential">{t("One way, in order", "باتجاه واحد وبالترتيب")}</option></NativeSelect>}</Field>
        </>}
        <Field label={t("AI assistance", "المساعدة الذكية")} className="md:col-span-2" hint={online && form.assistance === "strict" ? t("During a timed attempt, AI help is blocked in all of the student's courses.", "أثناء المحاولة المؤقتة تُحجب المساعدة الذكية في كل مقررات الطالب.") : t("Applies in this course while the activity is open.", "يُطبَّق في هذا المقرر طوال إتاحة النشاط.")}>{({ id, describedBy }) => <NativeSelect id={id} aria-describedby={describedBy} value={form.assistance} onChange={e => set({ assistance: e.target.value as AssistanceMode })}>{(Object.keys(ASSISTANCE) as AssistanceMode[]).map(m => <option key={m} value={m}>{t(...ASSISTANCE[m])}</option>)}</NativeSelect>}</Field>
        {form.delivery === "file_submission" && <label className="flex items-center gap-3 text-sm md:col-span-2"><input type="checkbox" className={checkbox} checked={form.allowResubmission} onChange={e => set({ allowResubmission: e.target.checked })} />{t("Allow resubmission before the closing time", "السماح بإعادة التسليم قبل موعد الإغلاق")}</label>}
        {published && <label className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-ink md:col-span-2"><input type="checkbox" className={checkbox} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{t("This activity is published. I confirm any change to its dates or rules applies to students now; it is recorded as a new policy version.", "هذا النشاط منشور. أؤكد أن أي تغيير في مواعيده أو قواعده يسري على الطلاب الآن، ويُسجَّل نسخةً جديدة من السياسة.")}</label>}
      </div>
      {errors.length > 0 && <ul role="alert" className="list-disc space-y-1 ps-5 text-sm text-danger">{errors.map(x => <li key={x}>{x}</li>)}</ul>}
    </Modal>
  );
}
