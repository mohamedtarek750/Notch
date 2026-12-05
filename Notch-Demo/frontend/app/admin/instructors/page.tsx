import { Suspense } from "react";
import type { Metadata } from "next";
import { PeopleList } from "@/features/admin/people";
export const metadata: Metadata = { title: "Instructors" };
export default function Page() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><PeopleList role="instructor" /></Suspense>;
}
