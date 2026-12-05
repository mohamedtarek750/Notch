import { Suspense } from "react";
import type { Metadata } from "next";
import { PersonDetailPage } from "@/features/admin/person-detail";

type Props = { params: Promise<{ studentId: string }> };
export const metadata: Metadata = { title: "Students" };

async function Content({ params }: Props) {
  const { studentId } = await params;
  return <PersonDetailPage role="student" personId={decodeURIComponent(studentId)} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><Content {...props} /></Suspense>;
}
