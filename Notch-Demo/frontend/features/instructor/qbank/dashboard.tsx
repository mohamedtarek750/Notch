"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, FileCheck2, Play, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { Status } from "@/features/instructor/portal/forms";
import { Metric, PageTitle, SectionTitle } from "@/features/instructor/portal/ui";
import { bankKinds, concepts, diffs, diffLabel, lectureOf, qtypes, sum, typeLabel, type Bank, type Question } from "./data";
import { useQb, type Tab } from "./store";
import { BankCatalogContext, Simulated, useQ } from "./shared";
import { loadQuestions } from "./live-data";
import { QbProvider } from "./detail";
import { QuestionTable } from "./repository";
import { PendingReview } from "./pending";
import { ExamStyleEditor } from "./exam-style";
import { GenerateWizard } from "./wizard";
import { ExamSimulation } from "./exam-sim";
import { EmptyState } from "@/features/instructor/portal/forms";
import { api } from "@/services/api-client";
import type { BankDashboard, BankOptions, BankRun, BankStats, DraftMix, SavedExamStyle } from "@/services/api-types";
import { useInstructorLive, useRequiredLive, type LiveCourse } from "@/features/instructor/live/session";
import { courses } from "@/features/student/portal/data";

function bankStats(all: ReturnType<typeof useQb.getState>["questions"], bank: Bank) {
  const mine = all.filter((q) => q.bank === bank && q.status !== "archived");
  const ok = mine.filter((q) => q.status === "approved");
  const count = <K extends string>(keys: K[], pick: (q: (typeof ok)[number]) => string) => Object.fromEntries(keys.map((k) => [k, ok.filter((q) => pick(q) === k).length])) as Record<K, number>;
  const perConcept = Object.fromEntries(concepts.filter((c) => c.approved).map((c) => [c.id, { approved: ok.filter((q) => q.conceptIds.includes(c.id)).length, total: mine.filter((q) => q.conceptIds.includes(c.id)).length }]));
  return {
    total: mine.filter((q) => q.status !== "rejected").length + mine.filter((q) => q.status === "rejected").length,
    approved: ok.length,
    pending: mine.filter((q) => q.status === "pending").length,
    rejected: mine.filter((q) => q.status === "rejected").length,
    byDiff: count(diffs, (q) => q.difficulty),
    byType: count(qtypes, (q) => q.type),
    perConcept,
    covered: Object.values(perConcept).filter((c) => c.approved > 0).length,
  };
}
type Stats = ReturnType<typeof bankStats>;

function Bars({ rows, total }: { rows: { key: string; label: string; n: number }[]; total: number }) {
  const { num } = useQ();
  return (
    <ul className="space-y-2">
      {rows.filter((r) => r.n > 0 || total === 0).map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,8.5rem)_1fr_2rem] items-center gap-2 text-sm"><span className="break-words leading-tight">{r.label}</span><Progress value={total ? (r.n / total) * 100 : 0} aria-label={r.label} /><span className="text-end tabular-nums">{num(r.n)}</span></li>
      ))}
    </ul>
  );
}

function ConceptsView({ bank, data, canReview }: { bank: Bank; data?: BankDashboard | null; canReview: boolean }) {
  const { t, num, conceptName, lectureName, text } = useQ();
  const catalog = data?.catalog;
  const questions = useQb((s) => s.questions);
  const other: Bank = bank === "practice" ? "exam" : "practice";
  const sp = useMemo(() => bankStats(questions, "practice"), [questions]);
  const se = useMemo(() => bankStats(questions, "exam"), [questions]);
  const open = (b: Bank, id: string) => { const s = useQb.getState(); s.setBank(b); s.setFilters(b, { concept: id, status: "all" }); s.setTab(b, "questions"); };
  const rows = data === undefined
    ? concepts.filter((c) => c.approved).map((c) => ({
      id: c.id, lectures: [`${lectureName(c.lecture)} · ${text(lectureOf(c.lecture)!.title)}`],
      practice: sp.perConcept[c.id], exam: se.perConcept[c.id],
    }))
    : (catalog?.concepts ?? []).map((c) => {
      const practice = data?.banks.practice.by_concept[c.id] ?? 0;
      const exam = data?.banks.exam.by_concept[c.id] ?? 0;
      return {
        id: c.id, lectures: [...new Set(c.locations.map((location) => lectureName(location.lecture_id)))],
        practice: { approved: practice, total: practice }, exam: { approved: exam, total: exam },
      };
    });
  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">{t("Questions are organized by approved knowledge concepts, because Adaptive tracks mastery per concept. A question can belong to several concepts.", "تُنظَّم الأسئلة بحسب المفاهيم المعتمدة لأن المنصة تتتبع الإتقان لكل مفهوم. يمكن أن ينتمي السؤال إلى عدة مفاهيم.")}</p>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-start text-sm">
          <caption className="sr-only">{t("Questions per concept", "الأسئلة لكل مفهوم")}</caption>
          <thead className="bg-muted/60"><tr>{[t("Concept", "المفهوم"), t("Lecture", "المحاضرة"), t("Practice (approved / all)", "التدريب (معتمد / الكل)"), t("Exam prep (approved / all)", "التحضير (معتمد / الكل)"), t("Open", "فتح")].map((h) => <th key={h} scope="col" className="p-3 text-start font-medium text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="p-5 text-muted-foreground">{t("No published concepts yet.", "لا توجد مفاهيم منشورة بعد.")}</td></tr>}
            {rows.map((c) => (
              <tr key={c.id} className="border-t">
                <th scope="row" className="p-3 text-start font-medium">{conceptName(c.id)}</th>
                <td className="p-3 text-muted-foreground">{c.lectures.join(" · ") || "—"}</td>
                <td className="p-3 tabular-nums">{num(c.practice.approved)} / {num(c.practice.total)}{c.practice.approved === 0 && <Badge tone="warning" className="ms-2">{t("No approved", "لا معتمد")}</Badge>}</td>
                <td className="p-3 tabular-nums">{num(c.exam.approved)} / {num(c.exam.total)}{c.exam.approved === 0 && <Badge tone="warning" className="ms-2">{t("No approved", "لا معتمد")}</Badge>}</td>
                <td className="p-3"><div className="flex flex-wrap gap-1"><Button disabled={data !== undefined && !canReview} size="sm" variant={bank === "practice" ? "default" : "outline"} onClick={() => open("practice", c.id)} aria-label={t(`Practice questions for ${conceptName(c.id)}`, `أسئلة التدريب لـ ${conceptName(c.id)}`)}>{t("Practice", "التدريب")}</Button><Button disabled={data !== undefined && !canReview} size="sm" variant={bank === "exam" ? "default" : "outline"} onClick={() => open("exam", c.id)} aria-label={t(`Exam questions for ${conceptName(c.id)}`, `أسئلة الامتحان لـ ${conceptName(c.id)}`)}>{t("Exam prep", "التحضير")}</Button></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <span className="sr-only">{other}</span>
    </div>
  );
}

function BankPanel({ bank, stats, liveStats, conceptTotal, onSim }: {
  bank: Bank; stats: Stats; liveStats?: BankStats | null; conceptTotal: number; onSim: () => void;
}) {
  const { t, num } = useQ();
  const style = useQb((s) => s.style);
  const exam = bank === "exam";
  const live = liveStats !== undefined;
  const target = style.typePct;
  const actual = (k: (typeof qtypes)[number]) => (stats.approved ? (stats.byType[k] / stats.approved) * 100 : 0);
  const fit = Math.max(0, Math.round(100 - (qtypes.reduce((a, k) => a + Math.abs(actual(k) - (target[k] ?? 0)), 0) / 2)));
  const approved = liveStats?.approved ?? (live ? 0 : stats.approved);
  const covered = liveStats?.covered ?? (live ? 0 : stats.covered);
  const total = live ? conceptTotal : Object.keys(stats.perConcept).length;
  const metric = (key: "approved" | "pending" | "total") => live ? liveStats ? num(liveStats[key]) : "…" : num(stats[key]);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label={t("Total questions", "إجمالي الأسئلة")} value={metric("total")} detail={live ? t("Published and awaiting checks", "منشورة وبانتظار الفحوص") : t(`${num(stats.rejected)} rejected`, `${num(stats.rejected)} مرفوض`)} icon={ClipboardList} />
        <Metric label={t("Approved", "المعتمدة")} value={metric("approved")} detail={live ? t("Published in this bank", "منشورة في هذا البنك") : t("Available in Assessment Center", "متاحة في مركز التقييم")} icon={FileCheck2} />
        <Metric label={live ? t("Awaiting automatic checks", "بانتظار الفحوص التلقائية") : t("Pending review", "بانتظار المراجعة")} value={metric("pending")} detail={live ? t("Publishes after checks pass", "تُنشر بعد اجتياز الفحوص") : t("Needs your decision", "تحتاج قرارك")} />
        <Metric label={exam && !live ? t("Exam-style fit", "ملاءمة أسلوب الامتحان") : t("Concept coverage", "تغطية المفاهيم")} value={exam && !live ? `${num(fit)}%` : live && !liveStats ? "…" : `${num(covered)}/${num(total)}`} detail={exam && !live ? t("Approved mix vs configured mix", "المزيج المعتمد مقابل المهيأ") : t("Concepts with an approved question", "مفاهيم لها سؤال معتمد")} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5"><SectionTitle title={t("Approved by difficulty", "المعتمد حسب الصعوبة")} /><Bars total={approved} rows={diffs.map((d) => ({ key: d, label: t(diffLabel[d]), n: live ? liveStats?.by_difficulty[d] ?? 0 : stats.byDiff[d] }))} /></Card>
        <Card className="p-5"><SectionTitle title={t("Approved by type", "المعتمد حسب النوع")} /><Bars total={approved} rows={live ? bankKinds.map((k) => ({ key: k, label: t(typeLabel[k]), n: liveStats?.by_type[k] ?? 0 })) : qtypes.map((k) => ({ key: k, label: t(typeLabel[k]), n: stats.byType[k] }))} /></Card>
      </div>
      {exam ? (
        <Card className="p-5">
          <SectionTitle title={t("Configured examination structure", "هيكل الامتحان المهيأ")} description={live ? t("This structure applies to the simulation preview.", "ينطبق هذا الهيكل على معاينة المحاكاة.") : t("Edit it in the Exam style tab. It guides generation and the exam simulation.", "عدّله في تبويب أسلوب الامتحان. يوجّه التوليد ومحاكاة الامتحان.")}>
            <div className="flex flex-wrap items-center gap-2">{live && <Simulated />}<Button onClick={onSim}><Play aria-hidden="true" />{t("Preview Exam Simulation", "معاينة محاكاة الامتحان")}</Button></div>
          </SectionTitle>
          {live && <p className="mb-3 text-sm text-muted-foreground">{t(`Exam-style fit (simulated): ${num(fit)}%`, `ملاءمة أسلوب الامتحان (محاكاة): ${num(fit)}٪`)}</p>}
          <div className="grid gap-4 text-sm sm:grid-cols-4">
            <p><span className="block text-muted-foreground">{t("Questions", "الأسئلة")}</span><strong>{num(style.totalQuestions)}</strong></p>
            <p><span className="block text-muted-foreground">{t("Total marks", "إجمالي الدرجات")}</span><strong>{num(style.totalMarks)}</strong></p>
            <p><span className="block text-muted-foreground">{t("Time", "الزمن")}</span><strong>{num(style.minutes)} {t("min", "دقيقة")}</strong></p>
            <p><span className="block text-muted-foreground">{t("Style source", "مصدر الأسلوب")}</span><strong>{style.files.some((f) => f.status === "analyzed") ? t("Analyzed exams (simulated)", "امتحانات محللة (محاكاة)") : t("Manual", "يدوي")}</strong></p>
          </div>
          <table className="mt-4 w-full text-sm"><thead><tr className="text-muted-foreground"><th className="py-1 text-start font-medium">{t("Type", "النوع")}</th><th className="text-end font-medium">{t("Target", "المستهدف")}</th><th className="text-end font-medium">{t("Approved now", "المعتمد حاليًا")}</th></tr></thead>
            <tbody>{qtypes.filter((k) => (target[k] ?? 0) > 0 || stats.byType[k] > 0).map((k) => <tr key={k} className="border-t"><td className="py-1.5">{t(typeLabel[k])}</td><td className="text-end tabular-nums">{num(target[k] ?? 0)}%</td><td className="text-end tabular-nums">{num(Math.round(actual(k)))}%</td></tr>)}</tbody></table>
          {sum(style.typePct) !== 100 && <p role="alert" className="mt-2 text-sm text-danger">{t("The configured type mix does not total 100%.", "لا يبلغ مزيج الأنواع المهيأ 100%.")}</p>}
        </Card>
      ) : (
        <Card className="p-5">
          <SectionTitle title={t("Concept coverage", "تغطية المفاهيم")} />
          <Progress value={100 * covered / Math.max(1, total)} aria-label={t("Concept coverage", "تغطية المفاهيم")} />
          {!live && <p className="mt-2 text-sm text-muted-foreground">{concepts.filter((c) => c.approved && stats.perConcept[c.id].approved === 0).length ? t("Concepts without an approved question: ", "مفاهيم بلا سؤال معتمد: ") + concepts.filter((c) => c.approved && stats.perConcept[c.id].approved === 0).map((c) => c.en).join(", ") : t("Every approved concept has at least one approved question.", "لكل مفهوم معتمد سؤال معتمد واحد على الأقل.")}</p>}
        </Card>
      )}
    </div>
  );
}

function Inner({ course, courseContext, demoCourseId }: { course?: LiveCourse; courseContext?: string; demoCourseId?: string }) {
  const { t, num } = useQ();
  const allDemoQuestions = useQb((s) => s.questions);
  const questions = allDemoQuestions.filter((question) => !demoCourseId || question.courseId === demoCourseId);
  const bank = useQb((s) => s.bank);
  const tabs = useQb((s) => s.tab);
  const notice = useQb((s) => s.notice);
  const [wizard, setWizard] = useState(false);
  const [sim, setSim] = useState(false);
  const [showRun, setShowRun] = useState(false);
  const [options, setOptions] = useState<BankOptions | null>(null);
  const [data, setData] = useState<BankDashboard | null>(null);
  const [items, setItems] = useState<Question[] | null>(null);
  const [run, setRun] = useState<BankRun | null>(null);
  const [reload, setReload] = useState(0);
  const courseId = course?.id;
  const loadKey = `${courseId}:${reload}`;
  const [failedLoad, setFailedLoad] = useState<string | null>(null);
  const loadError = failedLoad === loadKey;
  const canReview = !!course?.can_review;
  useEffect(() => {
    if (!courseId) return;
    let current = true;
    if (canReview) {
      void api.bankOptions(courseId).then((value) => { if (current) setOptions(value); })
        .catch(() => { if (current) setFailedLoad(loadKey); });
      void api.bankRun(courseId).then((value) => { if (current) setRun(value); })
        .catch(() => { if (current) setFailedLoad(loadKey); });
    }
    return () => { current = false; };
  }, [courseId, canReview, reload]);
  const running = run?.running ?? false;
  const runId = run?.id;
  const published = run?.concepts.reduce((count, row) => count + row.published, 0);
  useEffect(() => {
    if (!courseId) return;
    let current = true;
    void api.bank(courseId).then((summary) => {
      if (current) setData(summary);
    }).catch(() => { if (current) setFailedLoad(loadKey); });
    if (canReview) {
      void loadQuestions(courseId, () => current).then((questions) => {
        if (current) setItems(questions);
      }).catch(() => { if (current) setFailedLoad(loadKey); });
    }
    return () => { current = false; };
  }, [courseId, canReview, runId, published, reload]);
  const settings = data?.settings;
  const mix: DraftMix | undefined = settings && {
    kinds: { choice: settings.kinds.choice, critique: settings.kinds.critique, transfer: settings.kinds.transfer },
    difficulty: settings.difficulty, per_concept: settings.per_concept,
  };
  const updateStyle = (exam_style: SavedExamStyle) => setData((current) => current && { ...current, exam_style });
  const examSettings = courseId ? { courseId, style: data?.exam_style, onSave: updateStyle } : undefined;
  useEffect(() => {
    if (!courseId || !running) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const progress = await api.bankRun(courseId);
        if (!current) return;
        setRun(progress);
      } catch {
        if (current) setFailedLoad(loadKey);
      } finally {
        if (current) timer = setTimeout(() => { void poll(); }, 2000);
      }
    };
    timer = setTimeout(() => { void poll(); }, 2000);
    return () => { current = false; clearTimeout(timer); };
  }, [courseId, running, reload]);
  const sp = useMemo(() => bankStats(questions, "practice"), [questions]);
  const se = useMemo(() => bankStats(questions, "exam"), [questions]);
  const stats = bank === "practice" ? sp : se;
  const { setBank, setTab } = useQb.getState();
  const tab = tabs[bank];
  const list: [Tab, string, number | null][] = [["questions", t("Question repository", "مستودع الأسئلة"), course ? data?.banks[bank].approved ?? null : stats.approved], ["pending", t("Pending Review", "بانتظار المراجعة"), stats.pending], ["concepts", t("Concepts", "المفاهيم"), null], ...(bank === "exam" ? [["style", t("Exam style", "أسلوب الامتحان"), null] as [Tab, string, null]] : [])];
  return (
    <BankCatalogContext.Provider value={data?.catalog ?? null}>
    <QbProvider simulated={!!course} liveQuestions={items ?? undefined}>
    <div className="space-y-7 animate-fade-in">
      <PageTitle
        eyebrow={t("QUESTION BANK", "بنك الأسئلة")}
        title={t("Build a trusted question bank.", "ابنِ بنك أسئلة موثوقًا.")}
        description={course ? t(`Generate and organize questions by approved concept. ${course.code} · ${course.title.en}`, `ولّد الأسئلة ونظّمها بحسب المفاهيم المعتمدة. ${course.code} · ${course.title.ar}`) : t("Generate, review and organize questions by approved concept. Probability & Statistics (STAT 201) · mock approved knowledge model. Generation and quality checks are simulated.", "ولّد الأسئلة وراجعها ونظّمها بحسب المفاهيم المعتمدة. الاحتمالات والإحصاء (STAT 201) · نموذج معرفة معتمد تجريبي. التوليد وفحوصات الجودة محاكاة.")}
        action={<div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link href="/instructor/assessments">{t("Assessment Center", "مركز التقييم")}{course && <Simulated />}</Link></Button>{(!course || canReview) && <Button size="lg" disabled={!!course && (!options || !mix)} onClick={() => { setShowRun(false); setWizard(true); }}><Sparkles aria-hidden="true" />{t("Generate Questions", "توليد الأسئلة")}</Button>}</div>}
      />
      {!course && courseContext && (
        <p className="-mt-4 text-sm text-muted-foreground">
          {t(`Course selected: ${courseContext}. Fictional demo questions below are associated with this course.`, `المقرر المحدد: ${courseContext}. أسئلة تجريبية مرتبطة بهذا المقرر.`)}
        </p>
      )}
      <div role="status" aria-live="polite" className="min-h-5">{notice && <Status message={notice} />}</div>
      {loadError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><span>{t("Some Question Bank data could not load.", "تعذر تحميل بعض بيانات بنك الأسئلة.")}</span><Button variant="outline" size="sm" onClick={() => setReload((value) => value + 1)}>{t("Reload", "إعادة التحميل")}</Button></div>}
      {run && options && mix && <Button variant="outline" onClick={() => { setShowRun(true); setWizard(true); }}>{t("View generation progress", "عرض تقدم التوليد")}</Button>}
      <div role="tablist" aria-label={t("Question banks", "بنوك الأسئلة")} className="grid gap-4 md:grid-cols-2">
        {([["practice", t("Practice Question Bank", "بنك أسئلة التدريب"), t("Learn and master concepts with detailed feedback.", "تعلّم المفاهيم وأتقنها بتغذية راجعة مفصلة."), sp, "border-info"], ["exam", t("Exam Preparation Question Bank", "بنك أسئلة التحضير للامتحان"), course ? t("Practise with questions shaped by your saved exam style.", "تدرّب على أسئلة تسترشد بأسلوب امتحانك المحفوظ.") : t("Rehearse your examination style, marks and format.", "تمرّن على أسلوب امتحانك ودرجاته وصيغته."), se, "border-ai"]] as const).map(([id, title, purpose, s, border]) => (
          <button key={id} role="tab" type="button" id={`bank-${id}`} aria-selected={bank === id} onClick={() => setBank(id)} className={cn("rounded-2xl border-2 bg-card p-5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", bank === id ? `${border} bg-secondary/30 shadow-xs` : "border-border hover:border-primary/40")}>
            <p className="flex items-center gap-2 font-semibold">{title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{purpose}</p>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {(["total", "approved", "pending"] as const).map((key) => <span key={key} className={key === "approved" ? "text-success" : key === "pending" ? "text-warning" : undefined}><strong className="tabular-nums">{course ? data ? num(data.banks[id][key]) : "…" : num(s[key])}</strong> {t(key === "total" ? ["total", "إجمالي"] : key === "approved" ? ["approved", "معتمد"] : ["pending", "بانتظار"])}</span>)}
            </p>
          </button>
        ))}
      </div>
      <section role="tabpanel" aria-labelledby={`bank-${bank}`} className="space-y-6">
        <BankPanel bank={bank} stats={stats} onSim={() => setSim(true)} liveStats={course ? data?.banks[bank] ?? null : undefined} conceptTotal={data?.catalog.concepts.length ?? 0} />
        <div role="tablist" aria-label={t("Bank sections", "أقسام البنك")} className="inline-flex flex-wrap rounded-xl border bg-muted/50 p-1">
          {list.map(([id, label, n]) => <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(bank, id)} className={cn("flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === id ? "bg-card text-primary shadow-xs" : "text-muted-foreground hover:text-foreground")}>{label}{course && id === "pending" && <Simulated />}{n !== null && <Badge tone={id === "pending" ? "warning" : "neutral"}>{num(n)}</Badge>}</button>)}
        </div>
        {tab === "questions" && (!course ? <QuestionTable bank={bank} /> : canReview && items ? <QuestionTable bank={bank} liveQuestions={items} /> : <p className="text-sm text-muted-foreground">{!canReview ? t("Question details require review access.", "تتطلب تفاصيل الأسئلة صلاحية المراجعة.") : loadError ? t("Questions could not load.", "تعذر تحميل الأسئلة.") : t("Loading questions…", "جارٍ تحميل الأسئلة…")}</p>)}
        {tab === "pending" && <PendingReview bank={bank} />}
        {tab === "concepts" && <ConceptsView bank={bank} data={course ? data : undefined} canReview={canReview} />}
        {tab === "style" && bank === "exam" && <ExamStyleEditor live={examSettings} />}
      </section>
      <GenerateWizard key={wizard ? `${bank}-${showRun}` : "closed"} open={wizard} onClose={() => setWizard(false)} initialBank={bank}
        live={courseId && options && mix ? { courseId, options, mix, run, setRun, showRun, examStyle: examSettings } : undefined} />
      <ExamSimulation open={sim} onClose={() => setSim(false)} liveQuestions={course ? items ?? [] : undefined} />
    </div>
    </QbProvider>
    </BankCatalogContext.Provider>
  );
}

export function QuestionBank({ courseId }: { courseId?: string } = {}) {
  const course = courseId ? courses.find((item) => item.id === courseId) : undefined;
  const { t } = useQ();
  return useInstructorLive() ? <CourseQuestionBank courseId={courseId} /> : <Inner demoCourseId={courseId} courseContext={course ? t(course.title) : undefined} />;
}

function CourseQuestionBank({ courseId }: { courseId?: string }) {
  const session = useRequiredLive();
  const course = courseId ? session.courses.find((item) => item.id === courseId) : session.course;
  const { t } = useQ();
  if (!course) return <EmptyState title={t("No course assigned", "لا يوجد مقرر مسند")} description="" />;
  return <Inner key={course.id} course={course} />;
}
