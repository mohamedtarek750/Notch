import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminDashboard } from "@/features/admin/dashboard";
export const metadata: Metadata = { title: "Dashboard" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><AdminDashboard /></Suspense>;
}
