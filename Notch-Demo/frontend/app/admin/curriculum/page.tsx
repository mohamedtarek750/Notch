import { Suspense } from "react";
import type { Metadata } from "next";
import { CurriculumPage } from "@/features/admin/curriculum";
export const metadata: Metadata = { title: "Curriculum & Study Plans" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><CurriculumPage /></Suspense>;
}
