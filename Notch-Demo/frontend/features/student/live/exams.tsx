"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, Flag, Target } from "lucide-react";
import { api, ApiError } from "@/services/api-client";
import type { AttemptRequest, ExamPlan, Item, Readiness, SurveyAnswers } from "@/services/api-types";
import { itemChoices, nextClientSequence, separateWorkedSteps } from "@/services/practice-session";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { ExamStat } from "../student-exam-readiness";
import { ApiFeedback, useLiveSession } from "./workspace";

type Kind = "readiness" | "mock" | "posttest" | "survey";
export function LiveExamScreen({ kind }: { kind: Kind }) {
  const { me, t, language } = useLiveSession();
  const courses = me.courses.filter(c => c.access_role === "student");
  const [courseId, setCourseId] = useState(() => {
    const requested = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("course");
    return courses.find((c) => c.course_id === requested)?.course_id ?? courses[0]?.course_id ?? "";
  });
  return <div className="mx-auto max-w-5xl space-y-5" dir={language === "ar" ? "rtl" : "ltr"}>
    <label className="flex flex-wrap items-center gap-2 text-sm">{t("Course", "المقرر")}
      <select className="rounded-xl border border-input bg-card px-3 py-2" value={courseId} onChange={e => setCourseId(e.target.value)}>{courses.map(c => <option key={c.course_id} value={c.course_id}>{c.course_id}</option>)}</select>
    </label>
    {courseId ? <ExamContent key={`${kind}:${courseId}`} kind={kind} courseId={courseId} /> : <p>{t("No enrolled course.", "لا يوجد مقرر مسجل.")}</p>}
  </div>;
}
function ExamContent({ kind, courseId }: { kind: Kind; courseId: string }) {
  if (kind === "readiness") return <ReadinessScreen courseId={courseId} />;
  if (kind === "survey") return <SurveyScreen courseId={courseId} />;
  return <AssessmentScreen courseId={courseId} kind={kind} />;
}
const percent = (score: number | null | undefined) => score == null ? "—" : `${Math.round(score * 100)}%`;
const examLink = (screen: "st14" | "st15", courseId: string) => `/student/${screen}?course=${encodeURIComponent(courseId)}`;

function ReadinessScreen({ courseId }: { courseId: string }) {
  const { t, text } = useLiveSession();
  const [plan, setPlan] = useState<ExamPlan>({ name: "", date: "", concepts: [] });
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    api.examPlan(courseId).then(value => { if (active) setPlan(value); })
      .catch(failure => { if (active && !(failure instanceof ApiError && failure.status === 404)) setError(failure); });
    api.readiness(courseId).then(value => { if (active) setReadiness(value); })
      .catch(failure => { if (active) setError(failure); });
    return () => { active = false; };
  }, [courseId]);

  async function save() {
    setBusy(true); setError(null); setSaved(false);
    try {
      setPlan(await api.saveExamPlan(courseId, plan));
      setReadiness(await api.readiness(courseId));
      setSaved(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const totalWeight = readiness?.total_weight ?? 0;
  const coverage = totalWeight ? Math.round(100 * (readiness?.covered_weight ?? 0) / totalWeight) : 0;
  const signal = readiness?.readiness;
  const hasQuestions = !!readiness?.planned_questions;
  return <>
    <ApiFeedback error={error} t={t} />
    <Card><CardContent className="space-y-4 p-5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><Target className="size-4" aria-hidden="true" />{t("Exam readiness", "الاستعداد للامتحان")}</div>
      <div><h1 className="notch-page-title">{t("Are you ready for the exam?", "هل أنت مستعد للامتحان؟")}</h1><p className="mt-1 text-muted-foreground">{t("Review your exam coverage and the results of your latest completed mock.", "راجع تغطية الامتحان ونتائج آخر اختبار تجريبي أكملته.")}</p></div>
      {readiness ? <>
        <div className="grid gap-3 sm:grid-cols-3">
          <ExamStat label={t("Exam coverage", "تغطية الامتحان")} value={totalWeight ? `${coverage}%` : "—"} progress={totalWeight ? coverage : undefined} />
          <ExamStat label={t("Mock-based readiness", "الاستعداد وفق الاختبار التجريبي")} value={percent(signal)} progress={signal == null ? undefined : signal * 100} detail={signal == null ? t("Complete a mock for an estimate.", "أكمل اختبارًا تجريبيًا للحصول على تقدير.") : t("Based on assessed topics in your latest mock.", "يستند إلى الموضوعات المقيمة في آخر اختبار تجريبي.")} />
          <ExamStat label={t("Exam questions available", "أسئلة الامتحان المتاحة")} value={readiness.planned_questions ?? 0} detail={readiness.days_left == null ? undefined : t(`Days to exam: ${readiness.days_left}`, `الأيام حتى الامتحان: ${readiness.days_left}`)} />
        </div>
        {!hasQuestions && <p className="text-sm text-muted-foreground">{t("No Exam Preparation questions are published for this selection yet.", "لم تُنشر أسئلة تحضير لهذا الاختيار بعد.")}</p>}
        {hasQuestions && <Button asChild><Link href={examLink("st15", courseId)}>{t("Continue to mock exam", "الانتقال للاختبار التجريبي")}<ArrowRight aria-hidden="true" className="ms-2 size-4 rtl:-scale-x-100" /></Link></Button>}
      </> : !error && <p role="status">{t("Loading exam readiness…", "جارٍ تحميل الاستعداد للامتحان…")}</p>}
    </CardContent></Card>
    {!!readiness?.by_concept?.length && <Card><CardHeader><CardTitle>{t("Your review priorities", "أولويات المراجعة")}</CardTitle></CardHeader><CardContent className="space-y-3">
      {[...readiness.by_concept].sort((a, b) => (a.score ?? 2) - (b.score ?? 2)).map(row => <div key={row.concept_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
        <span>{text(row.title)}</span><Badge tone={row.score == null ? "neutral" : row.score >= 0.7 ? "success" : "warning"}>{row.score != null ? percent(row.score) : row.questions ? t("Not assessed yet", "لم يُقيّم بعد") : t("Exam questions unavailable", "أسئلة الامتحان غير متاحة")}</Badge>
      </div>)}
    </CardContent></Card>}
    <Card><CardHeader><CardTitle>{t("Exam plan", "خطة الامتحان")}</CardTitle><CardDescription>{t("Choose the concepts to include and how much each one counts toward readiness.", "اختر المفاهيم ووزن كل منها في تقدير الاستعداد.")}</CardDescription></CardHeader><CardContent>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className="block">{t("Name", "الاسم")} <input required dir="auto" maxLength={120} className="mt-1 block rounded-lg border border-input bg-card p-2" value={plan.name} onChange={e => setPlan(v => ({ ...v, name: e.target.value }))} /></label>
        <label className="block">{t("Date", "التاريخ")} <input required type="date" className="mt-1 block rounded-lg border border-input bg-card p-2" value={plan.date} onChange={e => setPlan(v => ({ ...v, date: e.target.value }))} /></label>
        <fieldset className="space-y-2"><legend>{t("Concepts and weights", "المفاهيم والأوزان")}</legend>
          {readiness?.concepts?.map(concept => {
            const id = concept.concept_id;
            const row = plan.concepts.find(c => c.concept_id === id || c.concept_id === `c:${id}`);
            return <div key={id} className="flex flex-wrap items-center gap-3">
              <label><input type="checkbox" className="me-2 accent-primary" checked={!!row} onChange={e => setPlan(value => ({ ...value, concepts: e.target.checked ? [...value.concepts, { concept_id: id, weight: 1 }] : value.concepts.filter(c => c.concept_id !== row?.concept_id) }))} />{text(concept.title)}</label>
              {!concept.questions && <Badge tone="neutral">{t("Exam questions unavailable", "أسئلة الامتحان غير متاحة")}</Badge>}
              {row && <select aria-label={t(`Weight for ${text(concept.title)}`, `وزن ${text(concept.title)}`)} className="rounded border bg-card p-1" value={row.weight} onChange={e => { const weight = Number(e.target.value); setPlan(value => ({ ...value, concepts: value.concepts.map(c => c.concept_id === row.concept_id ? { ...c, weight } : c) })); }}>{[1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select>}
            </div>;
          })}
        </fieldset>
        <Button disabled={busy || !plan.concepts.length}>{t("Save exam plan", "حفظ خطة الامتحان")}</Button>
        {saved && <p role="status">{t("Exam plan saved.", "تم حفظ خطة الامتحان.")}</p>}
      </form>
    </CardContent></Card>
  </>;
}

function AssessmentScreen({ courseId, kind }: { courseId: string; kind: "mock" | "posttest" }) {
  const { t, text } = useLiveSession();
  const [items, setItems] = useState<Item[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [requests, setRequests] = useState<AttemptRequest[] | null>(null);
  const [completed, setCompleted] = useState(0);
  const [examId, setExamId] = useState("");
  const [result, setResult] = useState<Readiness | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const mock = kind === "mock";

  async function start() {
    setBusy(true); setError(null);
    try {
      if (mock) {
        const current = await api.readiness(courseId);
        if (!current.exam_id) return;
        setExamId(current.exam_id);
        setItems(await api.startMock(courseId, current.exam_id));
      } else setItems(await api.startPosttest(courseId));
    } catch (failure) { setError(failure); } finally { setBusy(false); }
  }

  async function finish() {
    if (!items || busy) return;
    const frozen = requests ?? items.filter(item => !item.answered).map(item => ({
      delivery_id: item.delivery_id, client_sequence: nextClientSequence(),
      ...(answers[item.delivery_id] ? { selected_option_id: answers[item.delivery_id] } : { unknown: true }), context: kind,
    }));
    setRequests(frozen); setBusy(true); setError(null);
    try {
      for (let i = completed; i < frozen.length; i++) {
        await api.attempt(courseId, frozen[i]);
        setCompleted(i + 1);
      }
      setResult(mock ? await api.finishMock(courseId, examId) : await api.finishPosttest(courseId));
    } catch (failure) { setError(failure); } finally { setBusy(false); }
  }

  const answered = items?.filter(item => item.answered || answers[item.delivery_id]).length ?? 0;
  return <>
    {mock && <Button variant="ghost" asChild><Link href={examLink("st14", courseId)}><ArrowLeft aria-hidden="true" className="me-2 size-4 rtl:-scale-x-100" />{t("Back to exam readiness", "العودة للاستعداد للامتحان")}</Link></Button>}
    <Card><CardContent className="space-y-4 p-5">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><ClipboardCheck className="size-4" aria-hidden="true" />{mock ? t("Mock exam", "الاختبار التجريبي") : t("Post-test", "الاختبار البعدي")}</div>
      <h1 className="notch-page-title">{t("Test your understanding", "اختبر فهمك")}</h1>
      {mock && <p className="text-muted-foreground">{t("Practise with published Exam Preparation questions. Feedback stays hidden until you submit.", "تدرّب على أسئلة التحضير المنشورة. تظهر النتائج بعد التسليم.")}</p>}
      {items && !result && <><div className="grid gap-3 sm:grid-cols-2">
        <ExamStat label={t("Questions answered", "الأسئلة المجابة")} value={`${answered} / ${items.length}`} />
        <ExamStat label={t("Unanswered questions", "الأسئلة دون إجابة")} value={items.length - answered} />
      </div><Progress aria-label={t("Exam progress", "تقدم الاختبار")} value={100 * answered / Math.max(1, items.length)} /></>}
      {!items && <Button disabled={busy} onClick={start}>{busy ? t("Loading…", "جارٍ التحميل…") : mock ? t("Start mock exam", "بدء الاختبار التجريبي") : t("Start", "ابدأ")}</Button>}
    </CardContent></Card>
    <ApiFeedback error={error} t={t} />
    {result ? <Card><CardHeader><CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-5 text-primary" aria-hidden="true" />{mock ? t("Mock exam completed", "تم إكمال الاختبار التجريبي") : t("Assessment completed", "تم إكمال التقييم")}</CardTitle></CardHeader>
      <CardContent className="space-y-4"><div role="status" className="grid gap-3 sm:grid-cols-2"><ExamStat label={t("Score", "النتيجة")} value={percent(result.score)} /><ExamStat label={t("Readiness", "الاستعداد")} value={percent(result.readiness)} /></div>
      {mock && <Button asChild><Link href={examLink("st14", courseId)}>{t("View exam readiness", "عرض الاستعداد للامتحان")}</Link></Button>}</CardContent>
    </Card> : items && <Card>
      <CardHeader><CardTitle>{t("Questions", "الأسئلة")}</CardTitle><CardDescription>{t("You can change an answer before submitting. Unanswered questions count as incorrect.", "يمكنك تغيير الإجابة قبل التسليم. تُحسب الأسئلة دون إجابة على أنها خاطئة.")}</CardDescription></CardHeader>
      <CardContent className="space-y-6">
        {items.map((item, index) => <fieldset key={item.delivery_id} disabled={busy || !!requests || item.answered} className="space-y-3 border-b pb-5">
          <legend className="font-semibold">{t(`Question ${index + 1}`, `السؤال ${index + 1}`)}{item.answered && <Badge className="ms-2" tone="success">{t("Submitted", "تم التسليم")}</Badge>}</legend>
          <p className="leading-7">{text(item.prompt)}</p>
          {separateWorkedSteps(item).length > 0 && <ol className="list-decimal space-y-1 ps-6">{separateWorkedSteps(item).map(step => <li key={step.id}>{text(step.text)}</li>)}</ol>}
          {itemChoices(item).map(choice => <label className="flex items-start gap-3 rounded-xl border p-3" key={choice.id}><input className="mt-1 accent-primary" type="radio" name={item.delivery_id} checked={answers[item.delivery_id] === choice.id} onChange={() => setAnswers(value => ({ ...value, [item.delivery_id]: choice.id }))} /><span>{text(choice.text)}</span></label>)}
        </fieldset>)}
        <Button disabled={busy} onClick={finish}><Flag aria-hidden="true" className="me-2 size-4" />{requests ? t("Retry submission", "إعادة محاولة التسليم") : mock ? t("Submit mock exam", "تسليم الاختبار التجريبي") : t("Finish", "إنهاء")}</Button>
      </CardContent>
    </Card>}
  </>;
}
const surveyKeys = ["usefulness", "trust", "language", "ease", "hints", "map", "pace", "recommend"] as const;
function SurveyScreen({ courseId }: { courseId: string }) {
  const { t } = useLiveSession();
  const [answers, setAnswers] = useState<Partial<SurveyAnswers>>({});
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit() { setBusy(true); setError(null); try { await api.survey(courseId, answers as SurveyAnswers); setDone(true); } catch (e) { setError(e); } finally { setBusy(false); } }
  return <div className="space-y-5"><h1 className="text-3xl font-semibold">Course survey</h1><ApiFeedback error={error} t={t} />{done ? <p role="status">Thank you for your feedback.</p> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}><p>Rate each item from 1 (low) to 5 (high).</p>{surveyKeys.map(key => <label className="block capitalize" key={key}>{key} <select required className="rounded border p-2" value={answers[key] ?? ""} onChange={e => setAnswers(v => ({ ...v, [key]: Number(e.target.value) }))}><option value="">Choose</option>{[1,2,3,4,5].map(n => <option key={n} value={n}>{n}</option>)}</select></label>)}<Button disabled={busy || surveyKeys.some(k => !answers[k])}>Submit survey</Button></form>}</div>;
}
