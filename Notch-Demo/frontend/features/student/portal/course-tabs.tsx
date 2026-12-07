"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/services/api-client";
import type { BandCounts, Course, EvidenceBand, LearningHistory, LearningOverview, LearningPositions, LearningStructure, NextActivity, Page } from "@/services/api-types";
import { Button } from "@/components/ui/button";
import { LiveCourseAnnouncements } from "./course";
import { useStudent } from "./context";
import type { StudentAssessment } from "./course-data";
import { ResumeAction } from "./resume-action";

const labels: Record<EvidenceBand, [string, string]> = { mastered: ["Mastered", "متقن"], developing: ["Developing", "قيد التطور"], insufficient_evidence: ["Insufficient evidence", "أدلة غير كافية"], not_assessed: ["Not assessed", "لم يُقيّم"] };
const colors: Record<EvidenceBand, string> = { mastered: "bg-success/15 text-success", developing: "bg-warning/15 text-warning", insufficient_evidence: "bg-secondary text-primary", not_assessed: "bg-muted text-muted-foreground" };
const activityLabels: Record<NextActivity["activity"], [string, string]> = {
  practice: ["Practice", "تدريب"],
  prerequisite_check: ["Prerequisite check", "تحقق من المتطلب السابق"],
  remediation: ["Review", "مراجعة"],
  explanation: ["Explanation", "شرح"],
};
type RecommendationResult = { status: "ready"; value: NextActivity } | { status: "empty" } | { status: "error" };

export function CoursePage({ courseId, section }: { courseId: string; section: string }) {
  const { t, language } = useStudent();
  const [retry, setRetry] = useState(0);
  const [lookup, setLookup] = useState<{ key: string; course: Course | null; error: boolean } | null>(null);
  const lookupKey = `${courseId}:${retry}`;
  const current = lookup?.key === lookupKey ? lookup : null;
  const course = current?.course ?? null;
  useEffect(() => {
    let active = true;
    const findCourse = async () => {
      let cursor: string | undefined;
      const seen = new Set<string>();
      while (true) {
        const page = await api.courses(cursor);
        const match = page.items.find(item => item.id === courseId);
        if (match) return match;
        const next = page.next_cursor ?? undefined;
        if (!next) return null;
        if (seen.has(next)) throw new Error("Course listing returned a repeated cursor.");
        seen.add(next);
        cursor = next;
      }
    };
    findCourse().then(value => {
      if (active) setLookup({ key: lookupKey, course: value, error: false });
    }).catch(() => {
      if (active) setLookup({ key: lookupKey, course: null, error: true });
    });
    return () => { active = false; };
  }, [courseId, lookupKey]);
  return <div className="space-y-6"><Link className="text-sm text-primary" href="/student/courses">{t("← My Courses", "→ مقرراتي")}</Link>
    {!current && <p role="status">{t("Loading course details…", "جارٍ تحميل تفاصيل المقرر…")}</p>}
    {current?.error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-danger-ink">{t("Course details could not be loaded.", "تعذر تحميل تفاصيل المقرر.")} <Button className="ms-2" variant="outline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button></div>}
    {current && !current.error && !course && <p role="status" className="rounded-xl border border-dashed p-4 text-muted-foreground">{t("Course details were not returned for this account. Course content remains subject to its own authorization.", "لم تُرجع تفاصيل المقرر لهذا الحساب. يظل الوصول للمحتوى خاضعًا لصلاحياته.")}</p>}
    <header><p className="text-sm text-primary"><bdi dir="ltr">{course?.code}</bdi></p><h1 className="mt-2 text-3xl font-semibold">{course?.title[language] ?? t("Course", "المقرر")}</h1></header>
    <CourseTabs key={`${courseId}:${section}`} courseId={courseId} section={section} courseName={course?.title[language] ?? t("Course", "المقرر")} />
  </div>;
}
export function Distribution({ bands }: { bands: BandCounts }) {
  const { t } = useStudent();
  return <dl className="space-y-2">{(Object.keys(labels) as EvidenceBand[]).map(b => <div key={b} className="flex gap-2 text-sm"><dd className="w-10 rounded-lg border py-2 text-center tabular-nums">{bands[b]}</dd><dt className={`flex-1 rounded-lg px-3 py-2 ${colors[b]}`}>{t(labels[b])}</dt></div>)}</dl>;
}
export function CourseTabs({ courseId, section: routeSection, courseName }: { courseId: string; section: string; courseName: string }) {
  const { t, language, date } = useStudent();
  // A tab click switches the tab inside the page and records the address in history, without a route request.
  // A route request per click was slow on mobile and was seen returning the Overview page for another tab.
  const [section, setSection] = useState(routeSection);
  const tab = section === "progress" || section === "path" ? "overview" : section === "lectures" || section === "labs" ? "materials" : section === "submissions" ? "assessments" : section;
  const [overview, setOverview] = useState<LearningOverview | null>(null);
  const [history, setHistory] = useState<LearningHistory | null>(null);
  const [structure, setStructure] = useState<LearningStructure | null>(null);
  const [activities, setActivities] = useState<StudentAssessment[] | null>(null);
  const [recommendationResult, setRecommendationResult] = useState<{ key: string; value: RecommendationResult } | null>(null);
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const [positions, setPositions] = useState<{ courseId: string; value: LearningPositions } | null>(null);
  const [kind, setKind] = useState(section === "labs" ? "lab" : "lecture");
  const [filter, setFilter] = useState("all");
  const [detail, setDetail] = useState<StudentAssessment | null>(null);
  const [detailError, setDetailError] = useState(false);
  const base = `/student/courses/${encodeURIComponent(courseId)}`;
  useEffect(() => {
    // Back and forward between in-page tabs change only the address, so read the tab from it.
    const sync = () => {
      const [, student, courses, id, next] = window.location.pathname.split("/");
      if (student === "student" && courses === "courses" && decodeURIComponent(id ?? "") === courseId) setSection(next || "progress");
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [courseId]);
  const recommendationKey = `${courseId}:${retry}`;
  const recommendation = recommendationResult?.key === recommendationKey ? recommendationResult.value : { status: "loading" as const };
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (tab === "grades" || tab === "announcements") return;
      if (tab === "assessments") {
        const items: StudentAssessment[] = []; let cursor: string | null = null;
        do { const page: Page<StudentAssessment> = await api.request(`/courses/${encodeURIComponent(courseId)}/activities${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`); items.push(...page.items); cursor = page.next_cursor ?? null; } while (cursor);
        if (active) setActivities(items);
      } else {
        const value = await api.learningOverview({ course_id: courseId }); if (active) setOverview(value);
        if (tab === "materials") { const value = await api.structure(courseId); if (active) setStructure(value); }
        else { const value = await api.learningHistory({ course_id: courseId }); if (active) setHistory(value); }
      }
      if (active) setFailure(false);
    };
    load().catch(() => { if (active) setFailure(true); }); return () => { active = false; };
  }, [courseId, tab, retry]);
  useEffect(() => {
    // Phase 6: saved learning places, validated by the server. A course without published content has none.
    if (tab !== "overview" && tab !== "materials") return;
    let active = true;
    api.learningPosition(courseId).then(value => { if (active) setPositions({ courseId, value }); }).catch(() => undefined);
    return () => { active = false; };
  }, [courseId, tab, retry]);
  const saved = positions?.courseId === courseId ? positions.value : null;
  useEffect(() => {
    if (tab !== "overview") return;
    let active = true;
    api.nextActivity(courseId).then(value => {
      if (active) setRecommendationResult({ key: recommendationKey, value: { status: "ready", value } });
    }).catch(error => {
      if (!active) return;
      setRecommendationResult({ key: recommendationKey, value: error instanceof ApiError && error.status === 404
        ? { status: "empty" }
        : { status: "error" } });
    });
    return () => { active = false; };
  }, [courseId, tab, retry, recommendationKey]);
  const row = overview?.courses.find(c => c.course_id === courseId);
  const tabs = [["overview", t("Overview", "نظرة عامة")], ["materials", t("Materials", "المواد")], ["announcements", t("Announcements", "الإعلانات")], ["assessments", t("Assessments", "التقييمات")], ["grades", t("Grades", "الدرجات")]];
  return <div className="space-y-6">
    <nav aria-label={t("Course navigation", "التنقل في المقرر")} className="flex flex-wrap gap-2 border-b">{tabs.map(([key, label]) => <Link key={key} href={`${base}/${key}`} onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (key === tab) return;
      setSection(key);
      window.history.pushState(null, "", `${base}/${key}`);
    }} aria-current={tab === key ? "page" : undefined} className={`border-b-2 px-4 py-3 text-sm font-medium ${tab === key ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>{label}</Link>)}</nav>
    {failure && <div role="alert" className="rounded-xl border p-4">{t("This information could not be loaded.", "تعذر تحميل المعلومات.")} <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button></div>}
    {tab === "overview" && (overview ? <>
      {saved?.resume && <ResumeAction resume={saved.resume} t={t} text={value => value[language]} />}
      <div className="grid gap-5 md:grid-cols-3">{[[t("Course mastery estimate", "تقدير إتقان المقرر"), overview.summary.mastery.value === null ? "—" : `${Math.round(overview.summary.mastery.value * 100)}%`], [t("Assessment coverage", "تغطية التقييم"), `${overview.summary.coverage.assessed} / ${overview.summary.coverage.total}`], [t("Concepts mastered", "مفاهيم متقنة"), String(overview.summary.mastered_concepts)]].map(([label, value]) => <article key={label} className="rounded-2xl border bg-card p-6"><h2 className="text-sm text-muted-foreground">{label}</h2><p className="mt-3 text-3xl font-semibold">{value}</p></article>)}</div>
      {overview.summary.mastery.value === null && <p className="text-muted-foreground">{t("Complete qualifying practice to build an evidence-based estimate.", "أكمل تدريبًا مؤهلًا لبناء تقدير قائم على الأدلة.")}</p>}
      <div className="grid gap-5 lg:grid-cols-2"><article className="rounded-2xl border bg-card p-6"><h2 className="mb-4 text-lg font-semibold">{t("Mastery distribution", "توزيع الإتقان")}</h2>{row && <Distribution bands={row.bands} />}</article><article className="rounded-2xl border bg-card p-6">
        <h2 className="text-lg font-semibold">{t("Recommended next step", "الخطوة التالية المقترحة")}</h2>
        {recommendation.status === "loading" && <p role="status" className="mt-3 text-sm text-muted-foreground">{t("Loading the learning recommendation…", "جارٍ تحميل توصية التعلم…")}</p>}
        {recommendation.status === "empty" && <p className="mt-3 text-sm text-muted-foreground">{t("No published learning recommendation is available yet.", "لا توجد توصية تعلم منشورة حاليًا.")}</p>}
        {recommendation.status === "error" && <div className="mt-3" role="alert"><p className="text-sm text-danger">{t("The learning recommendation could not be loaded.", "تعذر تحميل توصية التعلم.")}</p><Button className="mt-2" variant="outline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "إعادة المحاولة")}</Button></div>}
        {recommendation.status === "ready" && <div className="mt-3 rounded-xl bg-secondary/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">{t(...activityLabels[recommendation.value.activity])}</p>
          <p className="mt-2 font-semibold"><bdi dir="ltr">{recommendation.value.label.en}</bdi></p>
          <Button asChild className="mt-4"><Link href={`${base}/progress?${new URLSearchParams({ objective: recommendation.value.objective_id })}`}>{t("Open learning workspace", "فتح مساحة التعلم")}</Link></Button>
        </div>}
        <div className="mt-5 border-t pt-4">
          <h3 className="mb-3 text-sm font-semibold">{t("Focus concepts", "مفاهيم للتركيز")}</h3>
          {row?.focus.length ? row.focus.map(c => <div key={c.concept_id} className="mb-3 flex items-center justify-between gap-3"><bdi dir="ltr">{c.label.en}</bdi><Link className="text-primary underline" href={`${base}/progress?${new URLSearchParams({ concept: c.concept_id })}`}>{t("Study", "تعلّم")}</Link></div>) : <p className="text-sm text-muted-foreground">{t("No assessed learning gaps to show. Unassessed concepts are listed separately.", "لا توجد فجوات مقيمة لعرضها. المفاهيم غير المقيمة معروضة بشكل منفصل.")}</p>}
        </div>
      </article></div>
      <article className="rounded-2xl border bg-card p-6"><h2 className="mb-4 text-lg font-semibold">{t("Mastery development", "تطور الإتقان")}</h2>{!history ? <p role="status">{t("Loading history…", "جارٍ تحميل السجل…")}</p> : history.insufficient_history ? <p className="text-muted-foreground">{t("Not enough recorded history yet.", "لا يتوفر سجل كافٍ بعد.")}</p> : <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr><th className="p-2 text-start">{t("Week", "الأسبوع")}</th>{Object.values(labels).map(l => <th className="p-2 text-start" key={l[0]}>{t(l)}</th>)}</tr></thead><tbody>{history.weeks.map(w => <tr key={w.week_start} className="border-t"><td className="p-2">{date(w.week_start)}</td>{(Object.keys(labels) as EvidenceBand[]).map(b => <td key={b} className="p-2">{w.bands[b]}</td>)}</tr>)}</tbody></table></div>}</article>
    </> : !failure && <p role="status">{t("Loading analytics…", "جارٍ تحميل التحليلات…")}</p>)}
    {tab === "materials" && <><div className="flex gap-2">{[["lecture", t("Lectures", "المحاضرات")], ["lab", t("Labs", "المعامل")], ["tutorial", t("Tutorials", "الجلسات التعليمية")]].map(([id, label]) => <Button key={id} variant={kind === id ? "default" : "outline"} onClick={() => setKind(id)}>{label}</Button>)}</div>
      {!structure && !failure && <p role="status">{t("Loading materials…", "جارٍ تحميل المواد…")}</p>}
      {structure && !structure.lectures.some(s => s.session_type === kind) && <p className="rounded-xl border border-dashed p-8 text-muted-foreground">{t("No published sessions of this type.", "لا توجد جلسات منشورة من هذا النوع.")}</p>}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{structure?.lectures.filter(s => s.session_type === kind).map((s) => { const stats = row?.lectures.find(l => l.key === s.key); return <article key={s.key} className="rounded-2xl border bg-card"><header className="border-b p-5"><p className="mb-2 text-xs text-primary">{t(kind === "lab" ? "Lab" : kind === "tutorial" ? "Tutorial" : "Lecture", kind === "lab" ? "معمل" : "محاضرة")} {s.academic_order ?? "—"}</p><h2 className="text-lg font-semibold"><bdi>{s.title}</bdi></h2></header><div className="space-y-4 p-5">{stats && <><p className="text-sm text-muted-foreground">{stats.total} {t("eligible concepts", "مفاهيم مؤهلة")}</p><Distribution bands={stats.bands} /></>}<p className="text-xs text-muted-foreground">{t("Session completion is not yet recorded.", "إكمال الجلسة غير مسجل بعد.")}</p>{saved?.sessions[s.key]?.status === "available" ? <Button asChild className="w-full"><Link href={(saved.sessions[s.key] as { href: string }).href}>{t("Resume session", "استئناف الجلسة")}</Link></Button> : null}<Button asChild variant={saved?.sessions[s.key]?.status === "available" ? "outline" : "default"} className="w-full"><Link href={`${base}/lectures/${encodeURIComponent(s.key)}`}>{t("Open session", "فتح الجلسة")}</Link></Button><Link className="block text-center text-sm font-medium text-primary hover:underline" href={`${base}/lectures/${encodeURIComponent(s.key)}?view=summary`}>{t("Session summary", "ملخص الجلسة")}</Link></div></article>; })}</div></>}
    {tab === "assessments" && <><label className="flex items-center gap-3">{t("Assessment type", "نوع التقييم")}<select className="rounded-lg border bg-card p-3" value={filter} onChange={e => setFilter(e.target.value)}>{[["all", "All", "الكل"], ["assignment", "Assignments", "واجبات"], ["quiz", "Quizzes", "اختبارات قصيرة"], ["exam", "Exams", "امتحانات"], ["practical", "Practicals", "تقييمات عملية"]].map(([v,en,ar]) => <option key={v} value={v}>{t(en,ar)}</option>)}</select></label>
      {!activities && !failure && <p role="status">{t("Loading assessments…", "جارٍ تحميل التقييمات…")}</p>}
      {activities?.filter(a => filter === "all" || a.kind === filter).map(a => <article key={a.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5"><div><p className="text-xs text-primary">{a.kind} · {a.availability}</p><h2 className="mt-1 font-semibold">{a.title[language]}</h2><p className="mt-2 text-sm text-muted-foreground">{a.due_at ? `${t("Due", "الموعد النهائي")}: ${date(a.due_at)}` : t("No deadline published", "لم ينشر موعد نهائي")}</p></div><Button variant="outline" onClick={async () => { setDetailError(false); try { setDetail(await api.request<StudentAssessment>(`/courses/${encodeURIComponent(courseId)}/activities/${encodeURIComponent(a.id)}`)); } catch { setDetailError(true); } }}>{t("View instructions", "عرض التعليمات")}</Button></article>)}
      {activities && !activities.some(a => filter === "all" || a.kind === filter) && <p>{t("No published assessments match this filter.", "لا توجد تقييمات منشورة تطابق هذا المرشح.")}</p>}
      {detailError && <p role="alert">{t("Instructions could not be loaded.", "تعذر تحميل التعليمات.")}</p>}
      {detail && <article className="rounded-xl border bg-card p-5"><h2 className="font-semibold">{detail.title[language]}</h2><p className="my-3 whitespace-pre-wrap">{detail.instructions?.[language] || t("No additional instructions.", "لا توجد تعليمات إضافية.")}</p><Button variant="outline" onClick={() => setDetail(null)}>{t("Close", "إغلاق")}</Button></article>}
      <p className="text-sm text-muted-foreground">{t("Submission status and online assessment execution are not available yet. Follow your instructor’s published instructions.", "حالة التسليم وتنفيذ التقييم الإلكتروني غير متاحين بعد. اتبع تعليمات المدرس المنشورة.")}</p></>}
    {tab === "announcements" && <LiveCourseAnnouncements courseId={courseId} courseName={courseName} />}
    {tab === "grades" && <article className="rounded-2xl border bg-card p-8"><h2 className="text-xl font-semibold">{t("Academic grades", "الدرجات الأكاديمية")}</h2><p className="mt-3 text-muted-foreground">{t("Released grades and instructor feedback are not available through the academic service yet.", "الدرجات المعلنة وملاحظات المدرس غير متاحة عبر الخدمة الأكاديمية بعد.")}</p><p className="mt-3 text-sm text-muted-foreground">{t("Missing grades are not zero. Academic grades are separate from concept mastery.", "الدرجات المفقودة لا تعني صفرًا. الدرجات الأكاديمية مستقلة عن إتقان المفاهيم.")}</p></article>}
  </div>;
}
