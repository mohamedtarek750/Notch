import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminModeLayout } from "@/features/admin/mode-layout";

export const metadata: Metadata = { title: { default: "Admin Portal", template: "%s · Admin | Notch" } };

/** Fixes the Admin role for every screen under /admin. Django's own admin stays on the API origin (/admin/ on port 8000). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="min-h-dvh bg-background p-8"><div className="h-12 w-48 animate-pulse rounded-xl bg-muted" /></div>}>
    <AdminModeLayout>{children}</AdminModeLayout>
  </Suspense>;
}
