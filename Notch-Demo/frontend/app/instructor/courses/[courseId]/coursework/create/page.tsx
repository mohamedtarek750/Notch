import type { Metadata } from "next";
import { Suspense } from "react";
import { CourseworkCreatePage } from "@/features/instructor/coursework/create-page";

type Props = { params: Promise<{ courseId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseId } = await params;
  return { title: `Create coursework · ${courseId} · Instructor` };
}

async function Content({ params }: Props) {
  const { courseId } = await params;
  return <CourseworkCreatePage courseId={decodeURIComponent(courseId)} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<div className="space-y-5" role="status" aria-label="Loading coursework form"><div className="h-8 w-56 animate-pulse rounded-lg bg-muted" /><div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" /><div className="h-40 animate-pulse rounded-xl bg-muted" /></div>}><Content {...props} /></Suspense>;
}
