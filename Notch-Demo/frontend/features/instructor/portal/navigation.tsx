"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, LayoutDashboard, MessageCircle, Settings, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useShellCopy } from "@/components/layout/shell-copy";

type Item = { href: string; label: string; icon: LucideIcon; exact?: boolean };
const main: Item[] = [
  { href: "/instructor", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/instructor/courses", label: "My Courses", icon: BookOpen },
  { href: "/instructor/analytics", label: "Learning Analytics", icon: BarChart3 },
  { href: "/instructor/preferences", label: "Settings", icon: Settings },
];
const tools: Item[] = [
  { href: "/instructor/chatbot", label: "Chatbot", icon: MessageCircle },
];

/** Instructor sidebar. Same styling as the Student sidebar; Learning Analytics opens the instructor analytics workspace. */
export function InstructorNavigation({ drawer = false, onNavigate }: { drawer?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { text } = useShellCopy();
  const render = (items: Item[]) => items.map(({ href, label, icon: Icon, exact }) => {
    const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
    return (
      <li key={`${href}-${label}`}>
        <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={text(label)}
          className={cn("relative flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-sidebar-accent hover:text-sidebar-strong", active && "bg-sidebar-active text-secondary-foreground", !drawer && "md:max-lg:justify-center md:max-lg:px-0 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-0")}>
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          <span className={cn(!drawer && "md:max-lg:sr-only lg:group-data-[collapsed=true]/sidebar:sr-only")}>{text(label)}</span>
          {active && <span className="absolute inset-y-3 start-0 w-[3px] rounded-full bg-primary" aria-hidden="true" />}
        </Link>
      </li>
    );
  });
  return (
    <div>
      <ul className="grid gap-1">{render(main)}</ul>
      <p className={cn("mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-muted", !drawer && "md:max-lg:sr-only lg:group-data-[collapsed=true]/sidebar:sr-only")}>{text("Course tools")}</p>
      <ul className="grid gap-1">{render(tools)}</ul>
    </div>
  );
}
