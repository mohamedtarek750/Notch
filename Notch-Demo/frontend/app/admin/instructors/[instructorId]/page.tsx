import { Suspense } from "react";
import type { Metadata } from "next";
import { PersonDetailPage } from "@/features/admin/person-detail";

type Props = { params: Promise<{ instructorId: string }> };
export const metadata: Metadata = { title: "Instructors" };

async function Content({ params }: Props) {
  const { instructorId } = await params;
  return <PersonDetailPage role="instructor" personId={decodeURIComponent(instructorId)} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><Content {...props} /></Suspense>;
}
