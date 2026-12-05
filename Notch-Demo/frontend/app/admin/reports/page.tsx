import { Suspense } from "react";
import type { Metadata } from "next";
import { ReportsPage } from "@/features/admin/reports";
export const metadata: Metadata = { title: "Reports & Analytics" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><ReportsPage /></Suspense>;
}
