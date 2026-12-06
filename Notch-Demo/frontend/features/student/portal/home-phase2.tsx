"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, BookOpen, CalendarDays, Check, CirclePlay, Flame, GraduationCap, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api-client";
import type { AcademicTerm, LearningActivity, LearningOverview, Planner } from "@/services/api-types";
import { useLiveSession } from "@/features/student/live/workspace";
import { useStudent } from "./context";
import { useStudentCourses } from "./live-data";
import { weekOf } from "@/features/student/dashboard/planner-model";
import { studentHomePreviewEnabled } from "@/services/student-home-preview";
import type { StudentCourseList } from "./course-data";
import { latestResume } from "./resume";
import { ResumeAction } from "./resume-action";

const reasons: Record<string, readonly [string, string]> = {
  continue: ["Continue where you left off", "تابع من حيث توقفت"],
  review_prerequisite: ["Review a prerequisite to strengthen this topic", "راجع متطلبًا سابقًا لتقوية هذا الموضوع"],
  spaced_review: ["A timely review will help this stick", "مراجعة في وقت مناسب لترسيخ المعرفة"],
  exam_focus: ["Focus on this objective for your exam", "ركّز على هذا الهدف استعدادًا للاختبار"],
  prerequisites_strong: ["Your prerequisites for this concept look strong", "تبدو متطلبات هذا المفهوم السابقة قوية"],
  low_confidence: ["Keep practising while more independent evidence is collected", "واصل التدريب إلى أن تتوفر أدلة مستقلة إضافية"],
  minor_gap: ["Continue with extra support on this concept", "تابع مع دعم إضافي لهذا المفهوم"],
  gap_resolved: ["Continue with the concept after the prerequisite check", "تابع المفهوم بعد مراجعة المتطلب السابق"],
  struggle_no_prerequisite_gap: ["Try this concept again in a different practice question", "جرّب هذا المفهوم مجددًا في سؤال تدريبي مختلف"],
};

function cairoDay(offset = 0) {
  const value = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function Phase2StudentHome() {
  const { t, language, date } = useStudent();
  const { me } = useLiveSession();
  const params = useSearchParams();
  const { items, error: coursesError } = useStudentCourses();
  const [data, setData] = useState<{ overview?: LearningOverview; activity?: LearningActivity; planner?: Planner; current?: StudentCourseList; errors: string[] }>({ errors: [] });
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const lang = language === "ar" ? "ar" : "en";
  const localized = (value: { en: string; ar: string }) => value[lang] || value.en || value.ar;

  useEffect(() => {
    let active = true;
    const from = cairoDay();
    Promise.allSettled([api.learningOverview(), api.learningActivity({ weeks: 8 }), api.planner({ from, to: weekOf(from).end }), api.request<StudentCourseList>("/me/courses")])
      .then(([overview, activity, planner, current]) => {
        if (!active) return;
        const errors = [overview, activity, planner, current].map((result, index) => result.status === "rejected" ? ["overview", "activity", "planner", "courses"][index] : null).filter((value): value is string => !!value);
        setData({ overview: overview.status === "fulfilled" ? overview.value : undefined, activity: activity.status === "fulfilled" ? activity.value : undefined, planner: planner.status === "fulfilled" ? planner.value : undefined, current: current.status === "fulfilled" ? current.value : undefined, errors });
        setLoading(false);
      });
    return () => { active = false; };
  }, [revision]);

  const enrolled = (items ?? []).filter(row => row.enrolled);
  const practice = data.overview?.courses.flatMap(row => row.focus.map(focus => ({ ...focus, courseId: row.course_id }))) ?? [];
  const total = data.overview?.courses.filter(row => row.published).reduce((sum, row) => sum + row.total, 0) ?? 0;
  const counts = data.overview?.courses.filter(row => row.published).reduce((sum, row) => ({
    mastered: sum.mastered + row.bands.mastered,
    developing: sum.developing + row.bands.developing,
    insufficient: sum.insufficient + row.bands.insufficient_evidence,
    unassessed: sum.unassessed + row.bands.not_assessed,
  }), { mastered: 0, developing: 0, insufficient: 0, unassessed: 0 });
  const adaptivePlan = data.planner?.adaptive_items ?? [];
  const recommended = adaptivePlan.find(item => item.status === "active");
  // Resume Learning: only a saved, server-validated place (Phase 6); never the last course visited.
  const resume = latestResume(data.current?.items ?? []);
  const streak = data.activity?.streak.current_days ?? null;
  const activeDates = new Set(data.activity?.streak.qualifying_dates ?? []);
  const today = cairoDay();
  const weekStart = weekOf(today).start;
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const current = new Date(`${weekStart}T12:00:00Z`);
    current.setUTCDate(current.getUTCDate() + index);
    return current.toISOString().slice(0, 10);
  });
  const streakStart = streak && streak > 0 ? (() => { const current = new Date(`${today}T12:00:00Z`); current.setUTCDate(current.getUTCDate() - (activeDates.has(today) ? streak - 1 : streak)); return current.toISOString().slice(0, 10); })() : null;
  const preview = studentHomePreviewEnabled();
  const currentTerms = enrolled.map(row => row.course.term).filter((term): term is AcademicTerm => !!term?.is_current);
  const uniqueTerms = new Map(currentTerms.map(term => [term.id, term]));
  const semester = uniqueTerms.size === 1 ? uniqueTerms.values().next().value ?? null : null;
  const plan = data.planner?.items.filter(item => item.due_at.slice(0, 10) >= cairoDay() && item.due_at.slice(0, 10) <= weekOf(cairoDay()).end).slice(0, 4) ?? [];
  const masteryPercent = data.overview?.summary.mastery.value == null ? null : Math.round(data.overview.summary.mastery.value * 100);

  return <div className="notch-home -mt-7 space-y-5 animate-fade-in" data-testid="student-home-phase2">
    <section className="notch-home-hero relative isolate flex min-h-[150px] items-center overflow-hidden rounded-2xl border px-6 py-6 text-white sm:min-h-[160px] sm:px-8">
      <WaveArtwork className="absolute inset-y-0 end-0 -z-10 h-full w-[55%] opacity-90" />
      <div className="max-w-[68%] sm:max-w-[60%]">
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-[var(--notch-brand-soft-lavender)]">{t("Your learning space", "مساحة تعلّمك")}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-[40px]">{params.get("welcome") === "1" ? t(`Welcome to Notch, ${localized(me.name)}!`, `مرحبًا بك في نوتش يا ${localized(me.name)}!`) : t(`Good morning, ${localized(me.name)}!`, `صباح الخير، ${localized(me.name)}!`)}</h1>
        <p className="mt-2 text-sm text-[var(--notch-brand-fog)] sm:text-base">{t("Every step forward counts. Keep it going!", "كل خطوة إلى الأمام مهمة. واصل التقدم!")}</p>
      </div>
      {preview ? <span role="note" aria-label={t("Development preview · simulated data", "معاينة تطويرية · بيانات تجريبية")} className="absolute end-3 top-3 rounded-full border border-primary/30 bg-[var(--notch-brand-ink)]/90 px-2.5 py-1 text-[10px] text-[var(--notch-brand-soft-lavender)] sm:end-5 sm:top-4 sm:px-3 sm:text-xs">{t("Dev · simulated", "محاكاة تطويرية")}</span> : semester && <span className="absolute end-5 top-4 rounded-full border border-primary/30 bg-[var(--notch-brand-ink)]/80 px-3 py-1 text-xs text-[var(--notch-brand-soft-lavender)]">{localized(semester.name)}</span>}
    </section>

    {(coursesError || data.errors.length > 0) && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger-ink">
      <span>{t("Some learning information could not be loaded. The sections below show what is available.", "تعذّر تحميل بعض معلومات التعلم. تعرض الأقسام أدناه ما هو متاح.")}</span>
      <Button variant="outline" onClick={() => setRevision(value => value + 1)}>{t("Retry", "إعادة المحاولة")}</Button>
    </div>}

    <section aria-labelledby="home-overview" className="notch-home-card rounded-2xl border p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="home-overview" className="text-xl font-semibold sm:text-2xl">{t("Your learning at a glance", "تعلّمك في لمحة")}</h2><Link href="/student/dashboard?tab=analytics" className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-primary hover:underline">{t("View dashboard", "عرض لوحة المتابعة")}<ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" /></Link></div>
      {loading || !items ? <div className="mt-4 h-32 animate-pulse rounded-xl bg-muted" aria-busy="true" /> : <div className="mt-3 grid gap-5 lg:grid-cols-[.82fr_1.25fr_.9fr] lg:divide-x lg:divide-primary/20">
        <div className="flex items-center justify-center gap-5 lg:pe-5"><RingProgress value={masteryPercent} label={t("Overall mastery", "الإتقان العام")} /><p className="sr-only">{masteryPercent === null ? t("An aggregate mastery estimate is not available yet.", "تقدير الإتقان العام غير متاح بعد.") : t(`Average mastery estimate across ${data.overview?.summary.mastery.assessed_concepts ?? 0} assessed concepts.`, `متوسط تقدير الإتقان عبر ${data.overview?.summary.mastery.assessed_concepts ?? 0} من المفاهيم المقيمة.`)}</p></div>
        <div className="space-y-3 lg:px-6"><div className="flex items-center gap-3"><GraduationCap className="size-7 shrink-0 text-[var(--notch-brand-soft-lavender)]" aria-hidden="true" /><h3 className="font-semibold">{t("Concepts mastered", "مفاهيم متقنة")}</h3><strong className="ms-auto text-2xl tabular-nums">{counts ? `${counts.mastered}/${total}` : "—"}</strong></div><SegmentedProgress mastered={counts?.mastered ?? 0} developing={counts?.developing ?? 0} total={total} label={t("Concept evidence", "أدلة المفاهيم")} /><p className="text-xs text-muted-foreground">{counts ? t(`${counts.mastered} concepts have reached mastery`, `وصل ${counts.mastered} مفهومًا إلى الإتقان`) : t("Concept evidence is not available yet.", "أدلة المفاهيم غير متاحة بعد.")}</p><div className="border-t border-primary/20 pt-3"><h3 className="flex items-center gap-2 font-semibold"><BookOpen className="size-6 text-[var(--notch-brand-soft-lavender)]" aria-hidden="true" />{t("Needs practice", "تحتاج تدريبًا")}<span className="ms-auto">{practice.length} {t(practice.length === 1 ? "concept" : "concepts", practice.length === 1 ? "مفهوم" : "مفاهيم")}</span></h3>{practice.length ? <ul className="mt-2 space-y-1 text-sm text-muted-foreground">{practice.slice(0, 2).map(row => <li key={`${row.courseId}-${row.objective_id}`}>{localized(row.label)}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">{t("No specific practice focus is available yet.", "لا يوجد مجال تدريب محدد متاح بعد.")}</p>}<Link className="mt-2 inline-block text-sm font-semibold text-primary hover:underline" href="/student/dashboard?tab=analytics&focus=gaps">{t("Explore learning gaps", "استكشف فجوات التعلّم")} <ArrowRight className="inline size-4 rtl:rotate-180" aria-hidden="true" /></Link></div></div>
        <div className="space-y-3 lg:ps-6"><p className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><Flame className="size-7 text-[var(--notch-brand-soft-lavender)]" aria-hidden="true" />{t("Learning streak", "سلسلة التعلّم")}</p><p className="text-3xl font-semibold tabular-nums">{streak === null ? "—" : t(`${streak} ${streak === 1 ? "day" : "days"}`, `${streak} أيام`)}</p><div className="grid grid-cols-7 gap-1.5" role="group" aria-label={t("Activity this week", "النشاط هذا الأسبوع")}>{weekDays.map(day => { const isActive = activeDates.has(day); const inStreak = isActive && streakStart !== null && day >= streakStart && day <= today; const weekday = new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === "ar" ? "ar-EG" : "en", { weekday: "narrow", timeZone: "Africa/Cairo" }); return <div key={day} className="text-center"><span className="text-[11px] text-muted-foreground">{weekday}</span><span title={day} className={`mx-auto mt-2 grid size-8 place-items-center rounded-full ${inStreak ? "bg-gradient-to-br from-primary to-[var(--notch-brand-soft-lavender)] text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{isActive ? <Check className="size-4" aria-hidden="true" /> : ""}</span></div>; })}</div><p className="text-xs text-muted-foreground">{t("Recorded learning days this week", "أيام التعلّم المسجلة هذا الأسبوع")}</p></div>
      </div>}
    </section>

    <div className="grid gap-5 lg:grid-cols-2">
      <section aria-labelledby="home-plan" className="notch-home-card rounded-2xl border p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="home-plan" className="flex items-center gap-2 text-xl font-semibold"><CalendarDays className="size-6 text-[var(--notch-brand-soft-lavender)]" aria-hidden="true" />{t("Weekly learning plan", "خطة التعلّم الأسبوعية")}</h2>
          <Link href="/student/dashboard" className="min-h-10 content-center text-sm font-medium text-primary hover:underline">{t("This Week", "هذا الأسبوع")}⌄</Link>
        </div>
        {loading ? <div className="mt-5 h-40 animate-pulse rounded-xl bg-muted" aria-busy="true" /> : <>
          {adaptivePlan.length > 0 && <div className="mt-5">
            <h3 className="text-sm font-semibold text-muted-foreground">{t("Adaptive practice", "تدريب مخصص")}</h3>
            <ul className="notch-home-timeline mt-3">{adaptivePlan.map(item => <li key={item.id} className={`notch-home-timeline-item ${item.status === "active" ? "is-current" : ""}`}>
              <span className="notch-home-timeline-marker" aria-hidden="true"><span /></span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{localized(item.title)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{localized(item.course.title ?? { en: item.course_id, ar: item.course_id })} · {t("Suggested practice", "تدريب مقترح")}</p>
              </div>
            </li>)}</ul>
          </div>}
          {plan.length > 0 ? <ol className="notch-home-timeline mt-5">{plan.map(item => { const current = item.actionable && (item.availability === "open" || item.availability === "late"); return <li key={item.id} className={`notch-home-timeline-item ${current ? "is-current" : ""}`}><span className="notch-home-timeline-marker" aria-hidden="true">{current ? <span /> : null}</span><div className="min-w-0"><p className="font-medium">{localized(item.title)}</p><p className="mt-1 text-xs text-muted-foreground">{localized(item.course.title ?? { en: item.course_id, ar: item.course_id })} · {date(item.due_at, { weekday: "short", month: "short", day: "numeric" })}</p></div></li>; })}</ol> : <p className="mt-5 text-sm text-muted-foreground">{data.errors.includes("planner") ? t("The weekly academic plan could not be loaded.", "تعذّر تحميل الخطة الأكاديمية الأسبوعية.") : t("No published academic activities are due this week.", "لا توجد أنشطة أكاديمية منشورة مستحقة هذا الأسبوع.")}</p>}
        </>}
        <p className="mt-4 text-xs text-muted-foreground">{t("Published academic activities", "الأنشطة الأكاديمية المنشورة")}</p>
      </section>

      <section id="next-step" aria-labelledby="home-next" className="notch-home-recommendation relative isolate overflow-hidden rounded-2xl border p-5 text-white sm:p-6">
        <WaveArtwork className="absolute inset-y-0 end-0 -z-10 h-full w-3/4 opacity-35" />
        <h2 id="home-next" className="flex items-center gap-2 text-xl font-semibold text-[var(--notch-brand-soft-lavender)]"><Sparkles className="size-6" aria-hidden="true" />{t("Next recommended activity", "النشاط التالي المقترح")}</h2>
        {resume?.resume && <div className="mt-4 text-foreground"><p className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--notch-brand-fog)]"><bdi dir="ltr">{resume.code}</bdi> · {localized(resume.title)}</p><ResumeAction compact resume={resume.resume} t={t} text={localized} className="bg-card" /></div>}
        {!items ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-white/10" aria-busy="true" /> : recommended ? <div className="mt-5 grid gap-4 sm:grid-cols-[80px_1fr] sm:items-center">
          <div className="grid size-20 place-items-center rounded-2xl bg-primary/20 text-[var(--notch-brand-soft-lavender)]"><CirclePlay className="size-12" aria-hidden="true" /></div>
          <div><p className="text-xs font-medium uppercase tracking-wide text-[var(--notch-brand-fog)]">{localized(recommended.course.title ?? { en: recommended.course_id, ar: recommended.course_id })}</p><h3 className="mt-1 text-xl font-semibold sm:text-2xl">{localized(recommended.title)}</h3><p className="mt-2 max-w-md text-sm leading-6 text-[var(--notch-brand-fog)]">{t(...(reasons[recommended.reason_code] ?? reasons.continue))}</p></div>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2"><span className="text-sm text-[var(--notch-brand-fog)]">{t("Practice", "تدريب")}</span><Button asChild className="bg-[var(--notch-brand-soft-lavender)] text-[var(--notch-brand-ink)] hover:bg-[var(--notch-brand-violet-light)]"><Link href={recommended.destination.href}>{t("Continue learning", "متابعة التعلّم")}<ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" /></Link></Button></div>
        </div> : <><p className="mt-6 text-sm text-[var(--notch-brand-fog)]">{t("No supported practice recommendation is available right now.", "لا يوجد تدريب مقترح مدعوم ومتاح الآن.")}</p><Button asChild className="mt-5 bg-[var(--notch-brand-soft-lavender)] text-[var(--notch-brand-ink)]"><Link href="/student/courses">{t("Explore courses", "استكشف المقررات")}</Link></Button></>}
      </section>
    </div>
  </div>;
}

function RingProgress({ value, label }: { value: number | null; label: string }) {
  const progress = value ?? 0;
  return <div className="relative grid size-36 shrink-0 place-items-center rounded-full sm:size-40" style={{ background: `conic-gradient(from -90deg, var(--notch-brand-soft-lavender) ${progress}%, #3B2B50 ${progress}% 100%)` }} role="img" aria-label={value === null ? `${label}: unavailable` : `${label}: ${value}% average estimate`}><div className="grid size-[82%] place-content-center rounded-full bg-[var(--notch-home-card)] text-center"><strong className="text-4xl tabular-nums">{value === null ? "—" : `${value}%`}</strong><span className="mt-1 max-w-24 text-xs text-muted-foreground">{label}</span></div></div>;
}

function SegmentedProgress({ mastered, developing, total, label }: { mastered: number; developing: number; total: number; label: string }) {
  const segments = Math.min(total, 32);
  const done = total ? Math.round(mastered / total * segments) : 0;
  const growing = total ? Math.round(developing / total * segments) : 0;
  return <div role="img" aria-label={`${label}: ${mastered} mastered, ${developing} developing, ${total} total`} className="grid h-4 gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(segments, 1)}, minmax(0, 1fr))` }}>{Array.from({ length: segments }, (_, index) => <span key={index} className={`rounded-sm ${index < done ? "bg-[var(--notch-brand-soft-lavender)]" : index < done + growing ? "bg-primary/60" : "bg-muted"}`} />)}</div>;
}

function WaveArtwork({ className }: { className: string }) {
  return <svg aria-hidden="true" viewBox="0 0 720 220" preserveAspectRatio="none" className={className}><defs><linearGradient id="home-wave-a" x1="0" x2="1"><stop stopColor="#53227d" stopOpacity="0"/><stop offset=".55" stopColor="#a34bfa" stopOpacity=".82"/><stop offset="1" stopColor="#58248f" stopOpacity=".6"/></linearGradient><linearGradient id="home-wave-b" x1="0" x2="1"><stop stopColor="#712cae" stopOpacity="0"/><stop offset=".6" stopColor="#d393ff" stopOpacity=".8"/><stop offset="1" stopColor="#7e35d1" stopOpacity=".35"/></linearGradient><filter id="home-wave-glow"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><path d="M0 168 C115 160 157 128 244 151 S365 166 421 101 515 33 558 91 644 159 720 89" fill="none" stroke="url(#home-wave-a)" strokeWidth="32" opacity=".26"/><path d="M0 160 C130 146 174 125 250 148 S367 161 427 91 514 31 560 86 648 151 720 79" fill="none" stroke="url(#home-wave-b)" strokeWidth="3"/><path d="M0 174 C126 163 181 140 254 160 S376 172 435 108 515 48 565 101 650 169 720 94" fill="none" stroke="url(#home-wave-a)" strokeWidth="2" opacity=".85"/><path d="M0 144 C125 133 178 110 248 132 S366 145 416 77 506 20 550 68 638 132 720 57" fill="none" stroke="url(#home-wave-b)" strokeWidth="1.5" opacity=".7"/><g filter="url(#home-wave-glow)" fill="#f2d7ff"><circle cx="429" cy="90" r="4"/><circle cx="557" cy="85" r="4"/><circle cx="650" cy="139" r="3"/></g></svg>;
}
