import { Suspense } from "react";
import type { Metadata } from "next";
import { LectureDetail } from "@/features/instructor/semester/lecture-detail";
import { LiveLectureDetail } from "@/features/instructor/semester/live-lecture-detail";
import { isLiveMode } from "@/services/api-mode";

export const metadata: Metadata = { title: "Lecture · Semester Preparation" };

function materialId(segment: string) {
  try { return decodeURIComponent(segment); }
  catch { return segment; }
}

export default async function Page({ params }: { params: Promise<{ lectureId: string }> }) {
  const { lectureId } = await params;
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      {isLiveMode() ? <LiveLectureDetail lectureId={materialId(lectureId)} /> : <LectureDetail lectureId={lectureId} />}
    </Suspense>
  );
}
