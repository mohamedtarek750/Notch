import { Suspense } from "react";
import type { Metadata } from "next";
import { SettingsPage } from "@/features/admin/settings";
export const metadata: Metadata = { title: "Settings" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><SettingsPage /></Suspense>;
}
