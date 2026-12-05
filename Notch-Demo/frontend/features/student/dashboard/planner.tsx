"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList,
  Clock3, FileText, FlaskConical, GraduationCap, Inbox, Lock,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useStudent } from "@/features/student/portal/context";
import {
  TASK_FILTERS, TIMEZONE, cairoDay, dueLabel, filterTasks, monthGrid, onDay, sortTasks, upcomingDeadlines,
  type PlannerEvent, type PlannerTask, type TaskFilter, type TaskKind,
} from "./planner-model";

const KIND_LABEL: Record<TaskKind, readonly [string, string]> = {
  assignment: ["Assignment", "واجب"],
  quiz: ["Quiz", "اختبار قصير"],
  exam: ["Exam", "امتحان"],
  practical: ["Practical", "عملي"],
};
const KIND_ICON = { assignment: FileText, quiz: ClipboardCheck, exam: GraduationCap, practical: FlaskConical } as const;
const FILTER_LABEL: Record<TaskFilter, readonly [string, string]> = {
  all: ["All tasks", "كل المهام"],
  assignments: ["Assignments", "الواجبات"],
  assessments: ["Assessments", "التقييمات"],
  submitted: ["Submitted", "المسلَّمة"],
  week: ["Due this week", "تستحق هذا الأسبوع"],
};
// Columns follow WEEK_START (Saturday).
const WEEKDAYS = [["Sat", "س"], ["Sun", "ح"], ["Mon", "ن"], ["Tue", "ث"], ["Wed", "ر"], ["Thu", "خ"], ["Fri", "ج"]] as const;

/** `source` is "demo" for labelled sample records and "live" for published activities from GET /me/planner. */
export function AcademicPlanner({ tasks, events, now, source }: {
  tasks: PlannerTask[];
  events: PlannerEvent[];
  now: Date;
  source: "demo" | "live";
}) {
  const { t, date, language } = useStudent();
  const n = (value: number) => value.toLocaleString(language === "ar" ? "ar-EG" : "en-US");
  const today = cairoDay(now);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [course, setCourse] = useState<string>("");
  const [month, setMonth] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const [selected, setSelected] = useState<string | null>(null);
  const courses = useMemo(() => [...new Map(tasks.map(task => [task.courseId, task.course])).entries()], [tasks]);
  const visible = sortTasks(filterTasks(tasks, filter, course || null, now), now);
  const grid = monthGrid(month.year, month.month);
  const detail = selected ? onDay(selected, tasks, events) : null;
  const time = (iso: string) => `${date(iso, { day: "numeric", month: "short" })} · ${date(iso, { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  const shiftMonth = (by: number) => {
    setSelected(null);
    setMonth(({ year, month }) => {
      const next = new Date(Date.UTC(year, month + by, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  };

  const status = (task: PlannerTask) => {
    const label = dueLabel(task, now);
    switch (label.kind) {
      case "submitted": return <Badge tone="success"><CheckCircle2 aria-hidden="true" />{t("Submitted", "تم التسليم")}</Badge>;
      case "graded": return <Badge tone="success"><CheckCircle2 aria-hidden="true" />{t("Graded", "تم التقييم")}</Badge>;
      case "closed": return <Badge tone="neutral"><Lock aria-hidden="true" />{t("Closed", "مغلق")}</Badge>;
      case "overdue": return <Badge tone="danger">{t("Overdue", "متأخر")}</Badge>;
      case "today": return <Badge tone="warning">{t("Due today", "يستحق اليوم")}</Badge>;
      case "tomorrow": return <Badge tone="warning">{t("Due tomorrow", "يستحق غدًا")}</Badge>;
      default: return <Badge tone="neutral">{t(`In ${label.days} days`, label.days === 2 ? "بعد يومين" : label.days <= 10 ? `بعد ${n(label.days)} أيام` : `بعد ${n(label.days)} يومًا`)}</Badge>;
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] [&>*]:min-w-0">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><ClipboardList className="size-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-xl font-semibold tracking-tight">{t("Academic tasks", "المهام الأكاديمية")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("Your assignments, quizzes and exams this semester.", "واجباتك واختباراتك وامتحاناتك في هذا الفصل.")}</p>
            </div>
          </div>
          {source === "demo" && <Badge tone="outline">{t("Sample data", "بيانات تجريبية")}</Badge>}
        </div>
        {source === "live" && !tasks.length && !events.length ? (
          <div role="status" className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
            <Inbox className="size-8 text-muted-foreground" aria-hidden="true" />
            <h3 className="font-semibold">{t("No assignments, quizzes or exams yet", "لا توجد واجبات أو اختبارات أو امتحانات بعد")}</h3>
            <p className="max-w-md text-sm text-muted-foreground">{t(
              "When your instructors publish academic activities in your courses, they appear here with their deadlines. Your lectures and learning progress are in Courses.",
              "عندما ينشر أساتذتك أنشطة أكاديمية في مقرراتك، تظهر هنا مع مواعيدها. تجد محاضراتك وتقدمك في التعلم داخل صفحة المقررات.",
            )}</p>
            <Button asChild variant="outline" size="sm"><Link href="/student/courses"><BookOpen aria-hidden="true" />{t("Open courses", "افتح المقررات")}</Link></Button>
          </div>
        ) : (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <div role="group" aria-label={t("Filter tasks", "تصفية المهام")} className="flex flex-wrap gap-2">
                {TASK_FILTERS.map(value => (
                  <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
                    className={cn("min-h-9 rounded-lg border px-3 text-sm font-medium transition-colors", filter === value ? "border-transparent bg-primary text-primary-foreground" : "hover:bg-muted")}>
                    {t(...FILTER_LABEL[value])}
                  </button>
                ))}
              </div>
              <label className="ms-auto flex items-center gap-2 text-sm">
                <span className="sr-only">{t("Course", "المقرر")}</span>
                <select value={course} onChange={event => setCourse(event.target.value)} className="min-h-9 rounded-lg border bg-card px-2 text-sm">
                  <option value="">{t("All courses", "كل المقررات")}</option>
                  {courses.map(([id, title]) => <option key={id} value={id}>{t(title)}</option>)}
                </select>
              </label>
            </div>
            <ul aria-label={t("Academic tasks", "المهام الأكاديمية")} className="mt-4 divide-y rounded-xl border">
              {visible.map(task => {
                const Icon = KIND_ICON[task.kind];
                return (
                  <li key={task.id}>
                    <Link href={task.href} className="flex flex-wrap items-center gap-3 p-4 transition-colors hover:bg-muted/50">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><Icon className="size-5" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{t(task.title)}</span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">{t(task.course)} · {t(...KIND_LABEL[task.kind])}</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><CalendarDays className="size-4" aria-hidden="true" />{time(task.due)}</span>
                      {status(task)}
                      <ChevronRight className="size-4 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
              {!visible.length && <li className="p-6 text-sm text-muted-foreground">{t("No tasks match this filter.", "لا توجد مهام تطابق هذا الاختيار.")}</li>}
            </ul>
          </>
        )}
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><CalendarDays className="size-5" aria-hidden="true" /></span>
          <h2 className="text-xl font-semibold tracking-tight">{t("Academic calendar", "التقويم الأكاديمي")}</h2>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <Button variant="ghost" size="icon" aria-label={t("Previous month", "الشهر السابق")} onClick={() => shiftMonth(-1)}><ChevronLeft className="rtl:rotate-180" /></Button>
          <h3 className="font-semibold">{date(`${grid.days[0]}T12:00:00+02:00`, { month: "long", year: "numeric" })}</h3>
          <Button variant="ghost" size="icon" aria-label={t("Next month", "الشهر التالي")} onClick={() => shiftMonth(1)}><ChevronRight className="rtl:rotate-180" /></Button>
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map(([en, ar]) => <span key={en} className="pb-2 text-xs text-muted-foreground">{t(en, ar)}</span>)}
          {Array.from({ length: grid.blanks }, (_, i) => <span key={`blank${i}`} />)}
          {grid.days.map(day => {
            const found = onDay(day, tasks, events);
            const busy = found.tasks.length + found.events.length > 0;
            return (
              <button key={day} type="button" aria-pressed={selected === day}
                aria-label={`${date(`${day}T12:00:00+02:00`, { day: "numeric", month: "long" })}${busy ? t(", has events", "، توجد أحداث") : ""}`}
                onClick={() => setSelected(selected === day ? null : day)}
                className={cn("relative min-h-10 rounded-lg text-sm transition-colors", selected === day ? "bg-primary text-primary-foreground" : day === today ? "bg-secondary font-bold text-primary" : "hover:bg-muted")}>
                {n(Number(day.slice(8)))}
                {busy && <span aria-hidden="true" className="absolute bottom-1 start-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t("All times are in Cairo time.", "جميع الأوقات بتوقيت القاهرة.")} <span className="sr-only">{TIMEZONE}</span></p>

        <div className="mt-5 border-t pt-5">
          {detail ? (
            <section aria-label={t("Selected day", "اليوم المختار")}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{date(`${selected}T12:00:00+02:00`, { weekday: "long", day: "numeric", month: "long" })}</h3>
                <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>{t("Show deadlines", "عرض المواعيد")}</Button>
              </div>
              <ul className="mt-3 space-y-2">
                {detail.tasks.map(task => (
                  <li key={task.id}><Link href={task.href} className="block rounded-lg border p-3 hover:bg-muted/50">
                    <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{t(task.title)}</span>{status(task)}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{t(task.course)} · {t(...KIND_LABEL[task.kind])} · {date(task.due, { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                  </Link></li>
                ))}
                {detail.events.map(event => (
                  <li key={event.id}><Link href={event.href} className="block rounded-lg border p-3 hover:bg-muted/50">
                    <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{t(event.title)}</span><Badge tone="brand">{t(event.kind)}</Badge></span>
                    <span className="mt-1 block text-sm text-muted-foreground">{t(event.course)} · {date(event.start, { hour: "2-digit", minute: "2-digit", hour12: false })}{event.location ? ` · ${t(event.location)}` : ""}</span>
                  </Link></li>
                ))}
                {!detail.tasks.length && !detail.events.length && <li className="text-sm text-muted-foreground">{t("Nothing scheduled on this day.", "لا يوجد شيء مجدول في هذا اليوم.")}</li>}
              </ul>
            </section>
          ) : (
            <>
              <h3 className="flex items-center gap-2 font-semibold"><Clock3 className="size-4 text-primary" aria-hidden="true" />{t("Upcoming deadlines", "المواعيد القادمة")}</h3>
              <ul className="mt-3 space-y-2">
                {upcomingDeadlines(tasks, now).map(task => (
                  <li key={task.id}><Link href={task.href} className="flex flex-wrap items-center gap-2 rounded-lg p-2 text-sm hover:bg-muted/50">
                    <span className="font-medium text-primary">{time(task.due)}</span>
                    <span className="min-w-0 flex-1">{t(task.title)} · <span className="text-muted-foreground">{t(...KIND_LABEL[task.kind])}</span></span>
                    {status(task)}
                  </Link></li>
                ))}
                {!upcomingDeadlines(tasks, now).length && <li className="text-sm text-muted-foreground">{t("No upcoming deadlines.", "لا توجد مواعيد قادمة.")}</li>}
              </ul>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
