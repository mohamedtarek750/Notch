"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, ArrowRight, BarChart3, Layers, Lightbulb, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import type { BandCounts, EvidenceBand, LearningActivity, LearningHistory, LearningOverview } from "@/services/api-types";
import { useStudent } from "@/features/student/portal/context";
import { cairoDay, weekOf } from "./planner-model";
import { DEMO_NOW } from "./demo-planner";
import { demoAnalytics } from "./demo-analytics";

export type AnalyticsData = { history: LearningHistory; activity: LearningActivity; overview: LearningOverview };

/** Bands in display order. Unassessed is its own band: missing evidence is never shown as weak or zero. */
export const BANDS: { band: EvidenceBand; label: readonly [string, string]; color: string }[] = [
  { band: "mastered", label: ["Mastered", "متقَن"], color: "var(--primary)" },
  { band: "developing", label: ["Developing", "قيد التطور"], color: "color-mix(in srgb, var(--primary) 55%, var(--card))" },
  { band: "insufficient_evidence", label: ["Needs more evidence", "يحتاج أدلة أكثر"], color: "color-mix(in srgb, var(--primary) 25%, var(--card))" },
  { band: "not_assessed", label: ["Not assessed yet", "لم يُقيَّم بعد"], color: "var(--muted)" },
];
const PERIODS = [4, 8, 12] as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const tooltipStyle = { backgroundColor: "var(--popover)", color: "var(--popover-foreground)", borderColor: "var(--border)", borderRadius: 12, fontSize: 13 };

export function LearningAnalytics() {
  const { t, language, student } = useStudent();
  const live = isLiveMode();
  const [course, setCourse] = useState("");
  const [weeks, setWeeks] = useState<number>(8);
  const key = `${course}|${weeks}`;
  const [fetched, setFetched] = useState<{ key: string; data?: AnalyticsData; error?: string } | null>(null);
  // Course choices are those of all enrollments, remembered from the last unfiltered response.
  const [enrolled, setEnrolled] = useState<{ id: string; title: { ar: string; en: string } }[]>([]);

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const query = { course_id: course || undefined, weeks };
    Promise.all([api.learningHistory(query), api.learningActivity(query), api.learningOverview(query)])
      .then(([history, activity, overview]) => {
        if (cancelled) return;
        setFetched({ key, data: { history, activity, overview } });
        if (!course) setEnrolled(overview.courses.map(c => ({ id: c.course_id, title: c.title })));
      })
      .catch((error: unknown) => { if (!cancelled) setFetched({ key, error: error instanceof ApiError ? error.code : "error" }); });
    return () => { cancelled = true; };
  }, [live, course, weeks, key]);

  const demo = useMemo(() => (live ? null : demoAnalytics(course, weeks, student)), [live, course, weeks, student]);
  const state = live
    ? { data: fetched?.key === key ? fetched.data : undefined, error: fetched?.key === key ? fetched.error : undefined, loading: fetched?.key !== key }
    : { data: demo ?? undefined, error: undefined, loading: false };
  const courses = (live ? enrolled : demoAnalytics("", weeks, student).overview.courses.map(c => ({ id: c.course_id, title: c.title })))
    .map(c => ({ id: c.id, title: language === "ar" ? c.title.ar : c.title.en }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!live && <Badge tone="outline" className="me-auto">{t("Sample data", "بيانات تجريبية")}</Badge>}
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">{t("Course", "المقرر")}</span>
          <select value={course} onChange={event => setCourse(event.target.value)} className="min-h-10 rounded-lg border bg-card px-3 text-sm">
            <option value="">{t("All courses", "كل المقررات")}</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">{t("Period", "الفترة")}</span>
          <select value={weeks} onChange={event => setWeeks(Number(event.target.value))} className="min-h-10 rounded-lg border bg-card px-3 text-sm">
            {PERIODS.map(n => <option key={n} value={n}>{t(`Last ${n} weeks`, n <= 10 ? `آخر ${n} أسابيع` : `آخر ${n} أسبوعًا`)}</option>)}
          </select>
        </label>
      </div>
      {state.error ? (
        <Card role="alert" className="p-6 text-sm">
          {t("Learning analytics could not be loaded. Try again in a moment.", "تعذّر تحميل تحليلات التعلّم. حاول مرة أخرى بعد قليل.")}
        </Card>
      ) : state.loading || !state.data ? (
        <div className="grid gap-6 lg:grid-cols-2" aria-busy="true">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-64 rounded-2xl" />)}</div>
      ) : !state.data.overview.courses.length ? (
        <Card role="status" className="p-8 text-center text-sm text-muted-foreground">
          {t("You are not enrolled in any course yet. Analytics appear once you study in an enrolled course.", "لست مسجلًا في أي مقرر بعد. تظهر التحليلات بعد أن تدرس في مقرر مسجّل.")}
        </Card>
      ) : (
        <AnalyticsCards data={state.data} now={live ? new Date() : DEMO_NOW} single={!!course} />
      )}
    </div>
  );
}

function CardHeader({ icon: Icon, title, description }: { icon: typeof Activity; title: string; description: string }) {
  return (
    <div className="mb-4 flex gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><Icon className="size-5" aria-hidden="true" /></span>
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function Legend() {
  const { t } = useStudent();
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {BANDS.map(b => <li key={b.band} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm border" style={{ background: b.color }} />{t(...b.label)}</li>)}
    </ul>
  );
}

function BandBar({ bands, total, label }: { bands: BandCounts; total: number; label: string }) {
  const { t } = useStudent();
  const text = BANDS.map(b => `${t(...b.label)} ${bands[b.band]}`).join("، ");
  return (
    <div role="img" aria-label={`${label}: ${text}`} className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
      {total > 0 && BANDS.map(b => bands[b.band] > 0 && <span key={b.band} style={{ width: `${(bands[b.band] / total) * 100}%`, background: b.color }} />)}
    </div>
  );
}

export function AnalyticsCards({ data, now, single }: { data: AnalyticsData; now: Date; single: boolean }) {
  const { t, date, language } = useStudent();
  const name = (value: { ar: string; en: string }) => (language === "ar" ? value.ar : value.en);
  const history = data.history.weeks.map(week => ({
    week: date(`${week.week_start}T12:00:00+02:00`, { day: "numeric", month: "short" }),
    ...Object.fromEntries(BANDS.map(b => [b.band, week.bands[b.band]])),
  }));
  const thisWeek = weekOf(cairoDay(now));
  const days = data.activity.days.filter(day => day.date >= thisWeek.start).map(day => ({
    day: date(`${day.date}T12:00:00+02:00`, { weekday: "short" }), total: day.total,
  }));
  const period = data.activity.weeks.reduce((sum, week) => ({ answers: sum.answers + week.answers, hints: sum.hints + week.hints, explanations: sum.explanations + week.explanations }), { answers: 0, hints: 0, explanations: 0 });
  const courses = data.overview.courses.filter(c => c.published);
  const areas = single
    ? (courses[0]?.lectures ?? []).map(l => ({ key: l.key ?? "other", label: l.title ?? t("Other concepts", "مفاهيم أخرى"), bands: l.bands, total: l.total }))
    : courses.map(c => ({ key: c.course_id, label: name(c.title), bands: c.bands, total: c.total }));
  const totals = courses.reduce((sum, c) => {
    BANDS.forEach(b => { sum[b.band] += c.bands[b.band]; });
    return sum;
  }, { mastered: 0, developing: 0, insufficient_evidence: 0, not_assessed: 0 } as BandCounts);
  const thisWeekActive = data.activity.weeks.at(-1)?.active_days ?? 0;
  const insights = (() => {
    const list: { key: string; title: string; detail: string; href: string; priority?: boolean }[] = [];
    for (const c of courses) for (const f of c.focus) list.push({
      key: `focus-${c.course_id}-${f.concept_id}`, priority: true,
      title: t(`Practise ${name(f.label)}`, `تدرّب على ${name(f.label)}`),
      detail: t(`${name(c.title)} · Your recent answers on this concept are mixed.`, `${name(c.title)} · إجاباتك الأخيرة على هذا المفهوم متفاوتة.`),
      href: `/student/courses/${encodeURIComponent(c.course_id)}/progress?objective=${encodeURIComponent(f.objective_id)}`,
    });
    for (const c of courses) if (c.bands.insufficient_evidence > 0) list.push({
      key: `evidence-${c.course_id}`,
      title: t(
        c.bands.insufficient_evidence === 1 ? "1 concept needs more practice to be assessed" : `${c.bands.insufficient_evidence} concepts need more practice to be assessed`,
        `مفاهيم تحتاج تدريبًا أكثر لتقييمها: ${c.bands.insufficient_evidence}`,
      ),
      detail: t(`${name(c.title)} · A few more independent answers will show where you stand.`, `${name(c.title)} · بضع إجابات مستقلة أخرى ستوضح مستواك.`),
      href: `/student/courses/${encodeURIComponent(c.course_id)}/practice`,
    });
    for (const c of courses) if (c.total > 0 && c.bands.not_assessed === c.total) list.push({
      key: `start-${c.course_id}`,
      title: t(`Start practising ${name(c.title)}`, `ابدأ التدرّب في ${name(c.title)}`),
      detail: t("You have no recorded answers in this course yet.", "لا توجد لك إجابات مسجلة في هذا المقرر بعد."),
      href: `/student/courses/${encodeURIComponent(c.course_id)}/lectures`,
    });
    return list.slice(0, 4);
  })();

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] [&>*]:min-w-0">
      <Card className="p-5 sm:p-6">
        <CardHeader icon={TrendingUp} title={t("Mastery over time", "الإتقان عبر الزمن")} description={t("Your concepts by evidence band at the end of each week.", "مفاهيمك حسب مستوى الأدلة في نهاية كل أسبوع.")} />
        {data.history.insufficient_history && (
          <p role="status" className="mb-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">{t(
            "Not enough history yet. The trend becomes meaningful after you practise in at least two different weeks.",
            "لا يوجد سجل كافٍ بعد. يصبح الاتجاه ذا معنى بعد أن تتدرب في أسبوعين مختلفين على الأقل.",
          )}</p>
        )}
        <figure className="m-0" dir="ltr">
          <div className="h-[240px] w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history} margin={{ top: 8, right: 8, bottom: 0, left: -24 }} accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="week" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
                <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={48} />
                <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={tooltipStyle} />
                {BANDS.map(b => <Bar key={b.band} isAnimationActive={false} dataKey={b.band} name={t(...b.label)} stackId="bands" fill={b.color} maxBarSize={40} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="sr-only"><table>
            <caption>{t("Concepts per evidence band by week", "المفاهيم حسب مستوى الأدلة لكل أسبوع")}</caption>
            <thead><tr><th scope="col">{t("Week", "الأسبوع")}</th>{BANDS.map(b => <th key={b.band} scope="col">{t(...b.label)}</th>)}</tr></thead>
            <tbody>{data.history.weeks.map((week, i) => <tr key={week.week_start}><th scope="row">{history[i].week}</th>{BANDS.map(b => <td key={b.band}>{week.bands[b.band]}</td>)}</tr>)}</tbody>
          </table></div>
        </figure>
        <Legend />
      </Card>

      <Card className="p-5 sm:p-6">
        <CardHeader icon={Layers} title={t("Concept mastery by area", "إتقان المفاهيم حسب المجال")} description={single ? t("Concepts of each lecture by evidence band.", "مفاهيم كل محاضرة حسب مستوى الأدلة.") : t("Concepts of each course by evidence band.", "مفاهيم كل مقرر حسب مستوى الأدلة.")} />
        <ul className="space-y-4">
          {areas.map(area => (
            <li key={area.key}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{area.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{t(`${area.bands.mastered} of ${area.total} mastered`, `${area.bands.mastered} من ${area.total} متقَنة`)}</span>
              </div>
              <BandBar bands={area.bands} total={area.total} label={area.label} />
            </li>
          ))}
          {!areas.length && <li className="text-sm text-muted-foreground">{t("No published concepts yet.", "لا توجد مفاهيم منشورة بعد.")}</li>}
        </ul>
        <Legend />
        <p className="mt-3 text-xs text-muted-foreground">{t(`${totals.mastered} mastered, ${totals.not_assessed} not assessed yet. Unassessed concepts are not counted as weak.`, `المتقَنة: ${totals.mastered}، وغير المقيَّمة بعد: ${totals.not_assessed}. لا تُحسب المفاهيم غير المقيَّمة ضعيفة.`)}</p>
      </Card>

      <Card className="p-5 sm:p-6">
        <CardHeader icon={Activity} title={t("Learning activity", "نشاط التعلّم")} description={t("Answers, hints and explanations you used this week.", "الإجابات والتلميحات والشروح التي استخدمتها هذا الأسبوع.")} />
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <p><span className="text-3xl font-semibold tabular-nums">{thisWeekActive}</span> <span className="text-sm text-muted-foreground">{t("active days this week", "الأيام النشطة هذا الأسبوع")}</span></p>
          <p className="text-sm text-muted-foreground">{t(`${plural(data.activity.active_days, "active day")} in the period`, `الأيام النشطة في الفترة: ${data.activity.active_days}`)}</p>
        </div>
        <figure className="m-0 mt-3" dir="ltr">
          <div className="h-[160px] w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -24 }} accessibilityLayer={false}>
                <XAxis dataKey="day" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
                <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={48} />
                <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={tooltipStyle} />
                <Bar isAnimationActive={false} dataKey="total" name={t("Interactions", "التفاعلات")} fill="var(--primary)" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="sr-only"><table>
            <caption>{t("Interactions per day this week", "التفاعلات لكل يوم هذا الأسبوع")}</caption>
            <tbody>{days.map(day => <tr key={day.day}><th scope="row">{day.day}</th><td>{day.total}</td></tr>)}</tbody>
          </table></div>
        </figure>
        <p className="mt-3 text-xs text-muted-foreground">{t(
          `In the period: ${plural(period.answers, "answer")}, ${plural(period.hints, "hint")}, ${plural(period.explanations, "explanation")}. Time spent is not measured.`,
          `في الفترة: الإجابات ${period.answers}، والتلميحات ${period.hints}، والشروح ${period.explanations}. لا يُقاس الوقت المستغرق.`,
        )}</p>
      </Card>

      <Card className="p-5 sm:p-6">
        <CardHeader icon={Lightbulb} title={t("Recommended next steps", "الخطوات المقترحة")} description={t("Based on your recorded answers in each course.", "مبنية على إجاباتك المسجلة في كل مقرر.")} />
        <ul className="space-y-2">
          {insights.map(item => (
            <li key={item.key}>
              <Link href={item.href} className="flex items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/50">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><BarChart3 className="size-4" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{item.title}</span>
                  <span className="block text-sm text-muted-foreground">{item.detail}</span>
                </span>
                {item.priority && <Badge tone="warning">{t("Focus", "أولوية")}</Badge>}
                <ArrowRight className="size-4 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
              </Link>
            </li>
          ))}
          {!insights.length && <li className="text-sm text-muted-foreground">{t("Nothing needs attention right now. Keep practising to build more evidence.", "لا شيء يحتاج انتباهك الآن. واصل التدرّب لبناء أدلة أكثر.")}</li>}
        </ul>
      </Card>
    </div>
  );
}
