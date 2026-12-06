import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LiveLectureLearning, StudentCourse } from "@/features/student/portal/course";
import { CoursePage } from "@/features/student/portal/course-tabs";
import { LivePracticeSession } from "@/features/student/student-practice-session";
import { isLiveMode } from "@/services/api-mode";
import Link from "next/link";
import { PersonalizedLearningPreview } from "@/features/student/live/personalized-learning-preview";
import {
  courses,
  sections,
  sectionLabels,
  type Section,
} from "@/features/student/portal/data";
type Props = {
  params: Promise<{ courseId: string; section?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseId, section } = await params;
  if (courseId === "fixture-classification" && process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE === "1") return { title: section?.[1] === "sample" ? "Classification outcomes · Learning" : "Classification outcomes · Lectures" };
  if (isLiveMode()) {
    const tab = sections.find((s) => s === section?.[0]);
    return { title: section?.[0] === "practice" ? "Practice" : section?.[0] === "lectures" && section.length > 1 ? "Lecture" : tab && tab !== "progress" ? sectionLabels[tab][0] : "Course" };
  }
  const course = courses.find((c) => c.id === courseId);
  const tab = sections.find((s) => s === section?.[0]) ?? "progress";
  return {
    title: course
      ? `${course.title[0]} · ${sectionLabels[tab][0]}`
      : "Course not found",
  };
}
async function CourseContent({ params, searchParams }: Props) {
  const { courseId, section } = await params;
  if (courseId === "fixture-classification" && process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE === "1") {
    if (section?.[0] === "lectures" && section[1] === "sample") return <PersonalizedLearningPreview />;
    if (!section?.length || (section.length === 1 && section[0] === "lectures")) return <div className="mx-auto max-w-3xl space-y-6"><Link href="/student/courses" className="text-sm text-muted-foreground">← My Courses</Link><p className="text-xs font-semibold text-brand">SYNTHETIC PREVIEW · CET351</p><h1 className="text-3xl font-semibold">Classification outcomes</h1><p className="text-muted-foreground">This isolated course fixture demonstrates a lecture journey without creating a published course or academic record.</p><h2 className="text-xl font-semibold">Lectures</h2><Link href="/student/courses/fixture-classification/lectures/sample" className="block rounded-xl border bg-card p-5 hover:border-brand"><strong>Sample lecture · Classification outcomes</strong><span className="mt-2 block text-sm text-muted-foreground">Actual positives, predicted positives, precision and recall →</span></Link></div>;
    notFound();
  }
  // Live courses come from the API with the same tabs as the demo ("path" kept as an alias of progress), plus
  // practice. A lecture opens the learning page at lectures/<key>; older progress?concept= / ?objective= links
  // still open the learning page.
  if (isLiveMode()) {
    const tab = section?.[0] ?? "progress";
    if (tab === "lectures" && section?.length === 2) return <LiveLectureLearning courseId={courseId} lectureKey={section[1]} />;
    if ((section?.length ?? 0) > 1) notFound();
    if (tab === "practice") return <LivePracticeSession courseId={courseId} />;
    if (tab === "progress" || tab === "path") {
      const query = await searchParams;
      if (query.concept || query.objective) return <LiveLectureLearning courseId={courseId} />;
      return <CoursePage courseId={courseId} section="overview" />;
    }
    if (["overview", "assessments", ...sections].includes(tab as Section)) return <CoursePage courseId={courseId} section={tab} />;
    notFound();
  }
  const course = courses.find((c) => c.id === courseId);
  const tab = section?.[0] ?? "progress";
  if (
    !course ||
    (section?.length ?? 0) > 1 ||
    !sections.includes(tab as Section)
  )
    notFound();
  return (
    <StudentCourse
      key={`${course.id}:${tab}`}
      id={course.id}
      section={tab as Section}
    />
  );
}

export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}
    >
      <CourseContent {...props} />
    </Suspense>
  );
}
