"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, BarChart3, BookOpen, Building2, CalendarRange, GraduationCap, HeartHandshake, KeyRound, LayoutDashboard,
  Link2, Route, Settings, UserRound, type LucideIcon,
} from "lucide-react";
import { useShellCopy } from "@/components/layout/shell-copy";
import { cn } from "@/lib/utils";
import { useAdmin, type Capability } from "./session";

type Item = { href: string; label: string; icon: LucideIcon; capability?: Capability };
type Group = { label: string; items: Item[] };

export const ADMIN_NAV: Group[] = [
  { label: "Overview", items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, capability: "admin.users.view" }] },
  { label: "User Management", items: [
    { href: "/admin/students", label: "Students", icon: GraduationCap, capability: "admin.users.view" },
    { href: "/admin/instructors", label: "Instructors", icon: UserRound, capability: "admin.users.view" },
    { href: "/admin/advisors", label: "Advisors", icon: HeartHandshake, capability: "admin.users.view" },
  ] },
  { label: "Academic Management", items: [
    { href: "/admin/faculties", label: "Faculties & Departments", icon: Building2, capability: "admin.users.view" },
    { href: "/admin/courses", label: "Courses", icon: BookOpen, capability: "admin.users.view" },
    { href: "/admin/enrollments", label: "Enrollments & Assignments", icon: Link2, capability: "admin.users.view" },
    { href: "/admin/academic-terms", label: "Academic Terms", icon: CalendarRange, capability: "admin.users.view" },
    { href: "/admin/curriculum", label: "Curriculum & Study Plans", icon: Route, capability: "admin.curriculum.manage" },
  ] },
  { label: "System Management", items: [
    { href: "/admin/reports", label: "Reports & Analytics", icon: BarChart3, capability: "admin.reports.view" },
    { href: "/admin/permissions", label: "Roles & Permissions", icon: KeyRound, capability: "admin.permissions.manage" },
    { href: "/admin/activity-logs", label: "Activity Logs", icon: Activity, capability: "admin.audit.view" },
    { href: "/admin/settings", label: "Settings", icon: Settings },
  ] },
];

/** Admin sidebar: same styling and collapse behavior as the Student and Instructor sidebars. Items follow backend capabilities. */
export function AdminNavigation({ drawer = false, onNavigate }: { drawer?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { text } = useShellCopy();
  const { can } = useAdmin();
  return <div className="space-y-5">
    {ADMIN_NAV.map(group => {
      const items = group.items.filter(item => !item.capability || can(item.capability));
      if (!items.length) return null;
      return <div key={group.label}>
        <p className={cn("mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-muted", !drawer && "md:max-lg:sr-only lg:group-data-[collapsed=true]/sidebar:sr-only")}>{text(group.label)}</p>
        <ul className="grid gap-0.5">
          {items.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return <li key={href}>
              <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={text(label)}
                className={cn("relative flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-sidebar-accent hover:text-sidebar-strong", active && "bg-sidebar-active text-secondary-foreground", !drawer && "md:max-lg:justify-center md:max-lg:px-0 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-0")}>
                <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                <span className={cn("truncate", !drawer && "md:max-lg:sr-only lg:group-data-[collapsed=true]/sidebar:sr-only")}>{text(label)}</span>
                {active && <span className="absolute inset-y-2.5 start-0 w-[3px] rounded-full bg-primary" aria-hidden="true" />}
              </Link>
            </li>;
          })}
        </ul>
      </div>;
    })}
  </div>;
}
