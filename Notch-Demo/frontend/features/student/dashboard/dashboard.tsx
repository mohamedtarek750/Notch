"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CalendarDays } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import { useStudent } from "@/features/student/portal/context";
import { AcademicPlanner } from "./planner";
import { LearningAnalytics } from "./analytics";
import { DEMO_NOW, demoPlanner } from "./demo-planner";
import { livePlanner } from "./live-planner";
import { addDays, cairoDay } from "./planner-model";

const TABS = [
  { id: "planner", icon: CalendarDays, label: ["Academic Planner", "المخطط الأكاديمي"] },
  { id: "analytics", icon: BarChart3, label: ["Learning Analytics", "تحليلات التعلّم"] },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Two tabs, Academic Planner first. `?tab=analytics` deep-links the second. */
export function StudentDashboard() {
  const { t, profile } = useStudent();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const tab: Tab = params.get("tab") === "analytics" ? "analytics" : "planner";
  const live = isLiveMode();
  const select = (next: Tab) => router.replace(next === "planner" ? pathname : `${pathname}?tab=${next}`, { scroll: false });
  const onKey = (event: React.KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: TABS.length - 1 - index }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const rtl = document.documentElement.dir === "rtl" && (event.key === "ArrowRight" || event.key === "ArrowLeft");
    const next = (index + (rtl ? -step : step) + TABS.length) % TABS.length;
    select(TABS[next].id);
    buttons.current[next]?.focus();
  };
  const demo = live ? null : demoPlanner(profile.submissions);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("Dashboard", "لوحة المتابعة")}</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">{t("Understand your progress and stay on top of your academic work.", "افهم تقدمك وتابع أعمالك الأكاديمية.")}</p>
      </div>
      <div role="tablist" aria-label={t("Dashboard sections", "أقسام لوحة المتابعة")} className="flex flex-wrap gap-2 border-b pb-3">
        {TABS.map(({ id, icon: Icon, label }, index) => (
          <button key={id} ref={node => { buttons.current[index] = node; }} type="button" role="tab" id={`dashboard-tab-${id}`}
            aria-selected={tab === id} aria-controls={`dashboard-panel-${id}`} tabIndex={tab === id ? 0 : -1}
            onClick={() => select(id)} onKeyDown={event => onKey(event, index)}
            className={cn("flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors", tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <Icon className="size-4" aria-hidden="true" />{t(label)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`dashboard-panel-${tab}`} aria-labelledby={`dashboard-tab-${tab}`}>
        {tab === "planner"
          ? live
            ? <LivePlanner />
            : <AcademicPlanner tasks={demo!.tasks} events={demo!.events} now={DEMO_NOW} source="demo" />
          : <LearningAnalytics />}
      </div>
    </div>
  );
}

// The calendar can browse about four months back and eight ahead of today (the server allows 366 days).
const PAST_DAYS = 120;
const AHEAD_DAYS = 240;

/** Published activities of the student's courses from GET /me/planner. */
function LivePlanner() {
  const { t } = useStudent();
  const [state, setState] = useState<{ data?: ReturnType<typeof livePlanner>; now?: Date; error?: boolean }>({});
  useEffect(() => {
    let cancelled = false;
    const today = cairoDay(new Date());
    api.planner({ from: addDays(today, -PAST_DAYS), to: addDays(today, AHEAD_DAYS) })
      .then(planner => { if (!cancelled) setState({ data: livePlanner(planner.items), now: new Date(planner.generated_at) }); })
      .catch(() => { if (!cancelled) setState({ error: true }); });
    return () => { cancelled = true; };
  }, []);
  if (state.error) return <Card role="alert" className="p-6 text-sm">{t("Your academic activities could not be loaded. Try again in a moment.", "تعذّر تحميل أنشطتك الأكاديمية. حاول مرة أخرى بعد قليل.")}</Card>;
  if (!state.data) return <div className="grid gap-6 xl:grid-cols-2" aria-busy="true">{[0, 1].map(i => <Skeleton key={i} className="h-96 rounded-2xl" />)}</div>;
  return <AcademicPlanner tasks={state.data.tasks} events={state.data.events} now={state.now!} source="live" />;
}
