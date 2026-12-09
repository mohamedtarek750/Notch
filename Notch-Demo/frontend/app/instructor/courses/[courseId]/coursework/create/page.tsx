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
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><Content {...props} /></Suspense>;
}
