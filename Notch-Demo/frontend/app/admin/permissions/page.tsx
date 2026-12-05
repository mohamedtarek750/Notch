import { Suspense } from "react";
import type { Metadata } from "next";
import { PermissionsPage } from "@/features/admin/permissions";
export const metadata: Metadata = { title: "Roles & Permissions" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><PermissionsPage /></Suspense>;
}
