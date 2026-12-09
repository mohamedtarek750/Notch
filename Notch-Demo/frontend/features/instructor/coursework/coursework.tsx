"use client";

import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { ChevronDown, ClipboardList, FilePlus2, ListChecks, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NativeSelect, Status } from "@/features/instructor/portal/forms";
import { PageTitle } from "@/features/instructor/portal/ui";
import { useInstructorLive } from "@/features/instructor/live/session";
import { LiveActivities } from "./live-activities";
import { Assignments } from "./assignments";
import { Attendance } from "./attendance";
import { Communication, Compose } from "./communication";
import { canRecord } from "./data";
import { TERMS } from "@/features/instructor/reports/data";
import { useCoursework, type Tab } from "./use-coursework";

export function Coursework({ courseId }: { courseId?: string } = {}) {
  const router = useRouter();
  const cw = useCoursework(courseId);
  const live = !!useInstructorLive();
  const { t, num, w, tab, scope } = cw;
  const archived = live ? false : cw.archived;
  const waiting = live ? 0 : cw.content.submissions.filter((item) => item.status === "submitted" && cw.inScope(item.courseId)).length;
  const unrecorded = w.sessions.filter((item) => item.courseId === scope[0]?.id && canRecord(item) && !item.recorded).length;
  const tabs: [Tab, string, string, number, string][] = [
    ["assignments", "Coursework", "الأعمال الدراسية", waiting, "bg-warning text-white"],
    ["attendance", "Attendance", "الحضور", live ? 0 : unrecorded, "bg-warning text-white"],
    ...(!live ? [["communication", "Communication", "التواصل", cw.unread, "bg-danger text-white"] as [Tab, string, string, number, string]] : []),
  ];
  const selectedTab: Tab = live && tab === "communication" ? "assignments" : tab;

  const takeAttendance = () => {
    const course = scope[0];
    if (!course || live) return;
    const session = [...w.sessions]
      .filter((item) => item.courseId === course.id && canRecord(item) && !item.recorded)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    cw.goTo({ tab: "attendance", ...(session ? { session: session.id } : {}) });
  };
  const create = (kind: "quiz" | "assessment" | "assignment") => {
    const target = courseId ?? (cw.course === "all" ? scope[0]?.id : cw.course);
    if (target) router.push(`/instructor/courses/${encodeURIComponent(target)}/coursework/create?type=${kind}`);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <PageTitle
        eyebrow={t("COURSEWORK", "الأعمال الدراسية")}
        title={t("Coursework", "الأعمال الدراسية")}
        description={t("Manage quizzes, assessments, assignments, and attendance for this course.", "أدر الاختبارات والتقييمات والواجبات والحضور لهذا المقرر.")}
        action={<div className="flex flex-wrap gap-2">
          <DropdownMenu.Root dir={cw.language === "ar" ? "rtl" : "ltr"}>
            <DropdownMenu.Trigger asChild>
              <Button disabled={archived}>
                <ClipboardList aria-hidden="true" />{t("Create", "إنشاء")}<ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={8} className="z-40 min-w-48 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-raised">
                <DropdownMenu.Item asChild><button type="button" onClick={() => create("quiz")} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary"><ListChecks aria-hidden="true" />{t("Quiz", "اختبار قصير")}</button></DropdownMenu.Item>
                <DropdownMenu.Item asChild><button type="button" onClick={() => create("assessment")} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary"><ClipboardList aria-hidden="true" />{t("Assessment", "تقييم")}</button></DropdownMenu.Item>
                <DropdownMenu.Item asChild><button type="button" onClick={() => create("assignment")} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary"><FilePlus2 aria-hidden="true" />{t("Assignment", "واجب")}</button></DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Button variant="outline" disabled={archived || live} onClick={takeAttendance} title={live ? t("Attendance is not available in Live Mode yet.", "الحضور غير متاح في الوضع المباشر حتى الآن.") : undefined}>
            <UserCheck aria-hidden="true" />{t("Take attendance", "تسجيل الحضور")}
          </Button>
        </div>}
      />
      {!live && <div role="search" aria-label={t("Filters", "المرشحات")} className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        {!courseId && <label className="grid gap-1 text-xs text-muted-foreground">{t("Course", "المقرر")}<NativeSelect value={cw.course} onChange={(event) => cw.setCourse(event.target.value)}><option value="all">{t("All my courses", "كل مقرراتي")}</option>{cw.assigned.map((item) => <option key={item.id} value={item.id}>{item.code} · {t(item.title)}</option>)}</NativeSelect></label>}
        <label className="grid gap-1 text-xs text-muted-foreground">{t("Academic term", "الفصل الأكاديمي")}<NativeSelect value={cw.term.id} onChange={(event) => cw.setTerm(event.target.value)}>{TERMS.map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}</NativeSelect></label>
      </div>}
      {archived && <p role="status" className="rounded-lg bg-warning-soft p-3 text-sm text-warning-ink">{t("Archived term: shown read-only as a demo snapshot of the current data. Creating and recording are turned off.", "فصل مؤرشف: يُعرض كلقطة تجريبية للقراءة فقط. الإنشاء وتسجيل الحضور معطلان.")}</p>}
      <div role="status" aria-live="polite" className="min-h-5">{w.notice && <Status message={w.notice} />}</div>
      <div role="tablist" aria-label={t("Coursework sections", "أقسام الأعمال الدراسية")} className="flex gap-1 overflow-x-auto border-b">
        {tabs.map(([id, en, ar, count, badge]) => <button key={id} type="button" role="tab" aria-selected={selectedTab === id} onClick={() => cw.setTab(id)} className={cn("relative min-h-11 whitespace-nowrap px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", selectedTab === id ? "text-primary after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-primary" : "text-muted-foreground hover:text-foreground")}>{t(en, ar)}{count > 0 && <span className={cn("ms-2 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", badge)}>{num(count)}</span>}</button>)}
      </div>
      <div role="tabpanel">
        {selectedTab === "attendance"
          ? live
            ? <div role="status" className="rounded-xl border border-dashed bg-card p-8 text-center"><h2 className="font-semibold">{t("Attendance is not available in Live Mode yet.", "الحضور غير متاح في الوضع المباشر حتى الآن.")}</h2><p className="mt-2 text-sm text-muted-foreground">{t("The official API does not currently provide course attendance records or recording.", "لا توفر الواجهة الرسمية حاليًا سجلات حضور المقرر أو تسجيلها.")}</p></div>
            : <Attendance cw={cw} />
          : live
            ? <LiveActivities creating={false} onCreated={() => {}} />
            : selectedTab === "communication"
              ? <Communication cw={cw} />
              : <Assignments cw={cw} onCreate={() => create("assignment")} />}
      </div>
      {!live && <Compose cw={cw} />}
    </div>
  );
}
