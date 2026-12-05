"use client";
import Link from "next/link";
import { ServerCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isLiveMode } from "@/services/api-mode";
import { AdminSession } from "./session";
import { Toaster } from "./ui";

/**
 * Live mode: the administrator signs in against the API and every screen reads the database.
 * Demo mode has no simulated Admin Portal: administration changes real records, so the page explains
 * how to reach it instead of showing invented data. Demo state can never grant admin access.
 */
export function AdminModeLayout({ children }: { children: React.ReactNode }) {
  if (!isLiveMode()) return <DemoNotice />;
  return <AdminSession>{children}<Toaster /></AdminSession>;
}

function DemoNotice() {
  return <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 p-8 text-center">
    <span className="grid size-12 place-items-center rounded-full bg-secondary text-brand-2"><ServerCog className="size-6" aria-hidden="true" /></span>
    <h1 className="text-xl font-semibold">The Admin Portal works with the Notch backend</h1>
    <p className="text-sm leading-6 text-muted-foreground" dir="rtl" lang="ar">تعمل بوابة الإدارة مع خادم نوتش، ولا توجد منها نسخة تجريبية.</p>
    <p className="text-sm leading-6 text-muted-foreground">Administration changes real accounts, courses and enrollments, so it has no simulated version. Start the app in live mode (docker compose up) and sign in with an administrator account.</p>
    <Button asChild variant="outline"><Link href="/demo">Back to the Demo Control Center</Link></Button>
  </main>;
}
