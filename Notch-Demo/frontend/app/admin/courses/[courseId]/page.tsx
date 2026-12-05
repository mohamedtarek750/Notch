import { Suspense } from "react";
import type { Metadata } from "next";
import { CourseDetailPage } from "@/features/admin/course-detail";

type Props = { params: Promise<{ courseId: string }> };
export const metadata: Metadata = { title: "Courses" };

async function Content({ params }: Props) {
  const { courseId } = await params;
  return <CourseDetailPage courseId={decodeURIComponent(courseId)} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}><Content {...props} /></Suspense>;
}
