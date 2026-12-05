import { Suspense } from "react";
import type { Metadata } from "next";
import { CoursesPage } from "@/features/admin/courses";
export const metadata: Metadata = { title: "Courses" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><CoursesPage /></Suspense>;
}
