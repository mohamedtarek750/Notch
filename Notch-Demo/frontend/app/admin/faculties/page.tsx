import { Suspense } from "react";
import type { Metadata } from "next";
import { CatalogPage } from "@/features/admin/catalog";
export const metadata: Metadata = { title: "Faculties & Departments" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><CatalogPage /></Suspense>;
}
