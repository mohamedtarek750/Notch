import { Suspense } from "react";
import type { Metadata } from "next";
import { ActivityPage } from "@/features/admin/activity";
export const metadata: Metadata = { title: "Activity Logs" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><ActivityPage /></Suspense>;
}
