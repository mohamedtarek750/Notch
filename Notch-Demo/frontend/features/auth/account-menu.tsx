"use client";

import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import Link from "next/link";
import { ChevronDown, LogOut, SlidersHorizontal, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useShellCopy } from "@/components/layout/shell-copy";
import { useLiveSession } from "@/features/student/live/workspace";
import { api } from "@/services/api-client";

type Language = "en" | "ar";

/** `compact`: a round icon button (the lecture workspace header); the name is shown inside the menu. */
export function PortalAccountMenu({ compact = false }: { compact?: boolean } = {}) {
  const { me } = useLiveSession();
  const { direction } = useShellCopy();
  const language = direction === "rtl" ? "ar" : "en";
  return <AccountMenu name={me.name[language]} language={language} compact={compact} signOut={async () => {
    await api.logout();
    window.location.replace("/login");
  }}>
    {me.role === "student" && <DropdownMenu.Item asChild className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary">
      <Link href="/student/st18"><SlidersHorizontal className="size-4" aria-hidden="true" />{language === "ar" ? "تفضيلات التعلّم" : "Learning preferences"}</Link>
    </DropdownMenu.Item>}
  </AccountMenu>;
}

export function AccountMenu({ name, language, signOut, children, compact = false }: { name: string; language: Language; signOut: () => Promise<void>; children?: React.ReactNode; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const ar = language === "ar";
  return <DropdownMenu.Root dir={ar ? "rtl" : "ltr"}>
    <DropdownMenu.Trigger asChild>
      {compact
        ? <Button variant="outline" size="icon-sm" className="rounded-full" aria-label={ar ? "الحساب" : "Account"} title={name}><UserRound aria-hidden="true" /></Button>
        : <Button variant="outline" size="sm" aria-label={ar ? "الحساب" : "Account"}>
          <UserRound aria-hidden="true" /><span className="hidden max-w-40 truncate sm:inline">{name}</span><ChevronDown aria-hidden="true" />
        </Button>}
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={8} className="z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-raised">
        <div className="truncate px-3 py-2 text-sm font-semibold">{name}</div>
        {children}
        <DropdownMenu.Item className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-secondary data-[highlighted]:text-primary" disabled={busy} onSelect={event => {
          event.preventDefault();
          setBusy(true); setError(false);
          void signOut().catch(() => setError(true)).finally(() => setBusy(false));
        }}>
          <LogOut className="size-4" aria-hidden="true" />{ar ? "تسجيل الخروج" : "Sign out"}
        </DropdownMenu.Item>
        {error && <p role="alert" className="px-3 py-2 text-sm text-danger-ink">{ar ? "تعذر تسجيل الخروج. حاول مجدداً." : "Could not sign out. Please try again."}</p>}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}
