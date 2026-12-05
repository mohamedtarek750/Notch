"use client";
import { useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { isLiveMode } from "@/services/api-mode";
import { useStudent } from "@/features/student/portal/context";
import { AcademicPlanner } from "./planner";
import { LearningAnalytics } from "./analytics";
import { DEMO_NOW, demoPlanner } from "./demo-planner";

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
            ? <AcademicPlanner tasks={[]} events={[]} now={new Date()} source="unavailable" />
            : <AcademicPlanner tasks={demo!.tasks} events={demo!.events} now={DEMO_NOW} source="demo" />
          : <LearningAnalytics />}
      </div>
    </div>
  );
}
