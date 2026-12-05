"use client";
import Link from "next/link";
import { AlertTriangle, BookOpen, CalendarRange, GraduationCap, HeartHandshake, Link2, ShieldCheck, UserMinus, UserPlus, UserRound, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { adminApi, type AuditEntry } from "./api";
import { BarList, Donut, Trend } from "./charts";
import { ACTIONS } from "./i18n";
import { useAdmin } from "./session";
import { Kpi, LoadState, Panel, useResource } from "./ui";

export function AdminDashboard() {
  const { t, num, pick, can } = useAdmin();
  const { data, error, loading, reload } = useResource(() => adminApi.dashboard(), []);
  const k = data?.kpis;
  const alerts = data ? [
    data.alerts.students_without_advisors && { text: t("{n} active students have no advisor.", { n: num(data.alerts.students_without_advisors) }), href: "/admin/enrollments?tab=advisors&view=unassigned" },
    data.alerts.courses_without_instructors.length && { text: t("{n} active courses have no instructor.", { n: num(data.kpis.courses_without_instructors) }), href: "/admin/courses?instructor=none" },
    data.alerts.unenrolled_students && { text: t("{n} active students are not enrolled in any course.", { n: num(data.alerts.unenrolled_students) }), href: "/admin/enrollments" },
    data.alerts.inactive_with_relations && { text: t("{n} inactive accounts still hold active course access or advising.", { n: num(data.alerts.inactive_with_relations) }), href: "/admin/students?status=inactive" },
    data.alerts.current_term === "missing" && { text: t("No current academic term is set."), href: "/admin/academic-terms" },
    data.alerts.courses_without_term && { text: t("{n} courses have no academic term.", { n: num(data.alerts.courses_without_term) }), href: "/admin/courses" },
    data.alerts.courses_without_major && { text: t("{n} courses are not placed in a major.", { n: num(data.alerts.courses_without_major) }), href: "/admin/faculties" },
    data.alerts.students_without_profile && { text: t("{n} active students have no faculty or major on file.", { n: num(data.alerts.students_without_profile) }), href: "/admin/students" },
  ].filter(Boolean) as { text: string; href: string }[] : [];
  const quick = [
    can("admin.users.create") && { href: "/admin/students?new=1", label: t("Add student"), icon: UserPlus },
    can("admin.users.create") && { href: "/admin/instructors?new=1", label: t("Add instructor"), icon: UserRound },
    can("admin.users.create") && { href: "/admin/advisors?new=1", label: t("Add advisor"), icon: HeartHandshake },
    can("admin.courses.manage") && { href: "/admin/courses?new=1", label: t("Create course"), icon: BookOpen },
    can("admin.enrollments.manage") && { href: "/admin/enrollments?tab=students&new=1", label: t("Enroll students"), icon: Link2 },
    can("admin.enrollments.manage") && { href: "/admin/enrollments?tab=instructors&new=1", label: t("Assign instructor"), icon: ShieldCheck },
    can("admin.advisors.assign") && { href: "/admin/enrollments?tab=advisors&new=1", label: t("Assign advisor"), icon: Users },
  ].filter(Boolean) as { href: string; label: string; icon: typeof UserPlus }[];

  return <>
    <PageHeader eyebrow={<><ShieldCheck className="size-3.5" aria-hidden="true" />{t("Admin Portal")}</>} title={t("Dashboard")}
      description={t("Institution overview from the live Notch database.")}
      actions={data?.current_term && <Badge tone="brand"><CalendarRange aria-hidden="true" />{t("Current term")}: {pick(data.current_term.name)}</Badge>} />
    <LoadState error={error} loading={loading} onRetry={reload} skeleton={<DashboardSkeleton />}>
      {data && k && <div className="space-y-6">
        <section aria-label={t("Overview")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label={t("Total students")} value={num(k.students)} icon={GraduationCap} tone="brand" hint={`${num(k.active_students)} ${t("Active").toLowerCase()}`} href="/admin/students" />
          <Kpi label={t("Total instructors")} value={num(k.instructors)} icon={UserRound} tone="brand" href="/admin/instructors" />
          <Kpi label={t("Total advisors")} value={num(k.advisors)} icon={HeartHandshake} tone="brand" href="/admin/advisors" />
          <Kpi label={t("Total courses")} value={num(k.courses)} icon={BookOpen} tone="brand" hint={`${num(k.active_courses)} ${t("Active").toLowerCase()}`} href="/admin/courses" />
        </section>
        <section aria-label={t("Needs attention")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label={t("Total enrollments")} value={num(k.enrollments)} icon={Link2} tone="success" href="/admin/enrollments" />
          <Kpi label={t("Students without courses")} value={num(k.unenrolled_students)} icon={UserMinus} tone={k.unenrolled_students ? "warning" : "neutral"} href="/admin/enrollments" />
          <Kpi label={t("Courses without instructors")} value={num(k.courses_without_instructors)} icon={AlertTriangle} tone={k.courses_without_instructors ? "danger" : "neutral"} href="/admin/courses?instructor=none" />
          <Kpi label={t("Students without advisors")} value={num(k.students_without_advisors)} icon={Users} tone={k.students_without_advisors ? "warning" : "neutral"} href="/admin/enrollments?tab=advisors&view=unassigned" />
        </section>

        <div className="grid gap-6 xl:grid-cols-3">
          <Panel title={t("Needs attention")} className="xl:col-span-2">
            {alerts.length ? <ul className="divide-y divide-border">
              {alerts.map(alert => <li key={alert.text} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning-ink"><AlertTriangle className="size-4" aria-hidden="true" /></span>
                <p className="min-w-0 flex-1 text-sm">{alert.text}</p>
                <Button asChild size="sm" variant="ghost"><Link href={alert.href}>{t("View")}</Link></Button>
              </li>)}
            </ul> : <p className="text-sm text-muted-foreground">{t("Everything is configured. No alerts right now.")}</p>}
          </Panel>
          <Panel title={t("Quick actions")}>
            {quick.length ? <ul className="grid grid-cols-2 gap-2">
              {quick.map(({ href, label, icon: Icon }) => <li key={href}>
                <Link href={href} className="flex h-full min-h-20 flex-col justify-between gap-2 rounded-lg border border-border p-3 text-sm font-medium outline-none transition-colors hover:border-primary hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring">
                  <Icon className="size-4 text-brand-2" aria-hidden="true" />{label}
                </Link>
              </li>)}
            </ul> : <p className="text-sm text-muted-foreground">{t("Your administrator account does not have this permission.")}</p>}
          </Panel>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title={t("Users by role")}>
            <Donut caption={t("Users by role")} data={[
              { label: t("Students"), value: data.roles.student.total },
              { label: t("Instructors"), value: data.roles.instructor.total },
              { label: t("Advisors"), value: data.roles.advisor.total },
            ]} />
          </Panel>
          <Panel title={t("Active vs inactive accounts")}>
            <Donut caption={t("Active vs inactive accounts")} data={[
              { label: t("Active"), value: data.roles.student.active + data.roles.instructor.active + data.roles.advisor.active },
              { label: t("Inactive"), value: data.roles.student.inactive + data.roles.instructor.inactive + data.roles.advisor.inactive },
              { label: t("No login"), value: data.roles.student.no_account + data.roles.instructor.no_account + data.roles.advisor.no_account },
            ]} />
          </Panel>
          <Panel title={t("Students by major")}>
            <BarList horizontal caption={t("Students by major")} data={data.students_by_major.map(m => ({ label: m.name ? pick(m.name) : t("No major on file"), value: m.count }))} />
          </Panel>
          <Panel title={t("Enrollments by course")}>
            <BarList caption={t("Enrollments by course")} data={data.enrollments_by_course.map(c => ({ label: c.code, value: c.count }))} />
          </Panel>
          <Panel title={t("Advisor caseload")}>
            <BarList horizontal caption={t("Advisor caseload")} data={data.advisor_caseload.map(a => ({ label: pick(a.name), value: a.count }))} />
          </Panel>
          <Panel title={t("Courses by major")}>
            <BarList horizontal caption={t("Courses by major")} data={data.courses_by_major.map(m => ({ label: m.name ? pick(m.name) : t("No major on file"), value: m.count }))} />
          </Panel>
          <Panel title={t("Accounts created per month")} description={t("From the audit log (account.create events).")}>
            <Trend caption={t("Accounts created per month")} data={data.account_creations.map(m => ({ label: m.month, value: m.count }))} />
          </Panel>
          <Panel title={t("Recent activity")} actions={can("admin.audit.view") && <Button asChild size="sm" variant="ghost"><Link href="/admin/activity-logs">{t("View all activity")}</Link></Button>}>
            <ActivityList entries={data.recent_activity} empty={t("No administrative activity yet.")} />
          </Panel>
        </div>
      </div>}
    </LoadState>
  </>;
}

export function ActivityList({ entries, empty }: { entries: AuditEntry[]; empty: string }) {
  const { language, date, pick, t } = useAdmin();
  if (!entries.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <ol className="space-y-3">
    {entries.map(entry => <li key={entry.id} className="flex gap-3">
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        <p className="font-medium">{ACTIONS[entry.action]?.[language === "ar" ? 1 : 0] ?? entry.action}</p>
        <p className="text-xs text-muted-foreground">{entry.actor ? pick(entry.actor.name) : t("System")} · <time dateTime={entry.occurred_at}>{date(entry.occurred_at, true)}</time></p>
      </div>
    </li>)}
  </ol>;
}

function DashboardSkeleton() {
  return <div className="space-y-6">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
    <div className="grid gap-6 lg:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-72 rounded-xl" />)}</div>
  </div>;
}
