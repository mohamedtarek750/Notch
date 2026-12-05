import { Suspense } from "react";
import type { Metadata } from "next";
import { TermsPage } from "@/features/admin/terms";
export const metadata: Metadata = { title: "Academic Terms" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><TermsPage /></Suspense>;
}
