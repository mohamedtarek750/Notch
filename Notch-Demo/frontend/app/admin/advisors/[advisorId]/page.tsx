import { Suspense } from "react";
import type { Metadata } from "next";
import { PersonDetailPage } from "@/features/admin/person-detail";

type Props = { params: Promise<{ advisorId: string }> };
export const metadata: Metadata = { title: "Advisors" };

async function Content({ params }: Props) {
  const { advisorId } = await params;
  return <PersonDetailPage role="advisor" personId={decodeURIComponent(advisorId)} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><Content {...props} /></Suspense>;
}
