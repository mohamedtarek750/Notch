import { Suspense } from "react";
import type { Metadata } from "next";
import { EnrollmentsPage } from "@/features/admin/enrollments";
export const metadata: Metadata = { title: "Enrollments & Assignments" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><EnrollmentsPage /></Suspense>;
}
