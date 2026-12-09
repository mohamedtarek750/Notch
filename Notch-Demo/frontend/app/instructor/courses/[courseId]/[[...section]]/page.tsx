import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { InstructorCourse, LiveInstructorCourse } from "@/features/instructor/portal/course";
import { isLiveMode } from "@/services/api-mode";
import type { Section as CourseSection } from "@/features/student/portal/data";
import {
  courses,
  sections,
  sectionLabels,
} from "@/features/student/portal/data";

type Props = { params: Promise<{ courseId: string; section?: string[] }> };
const extraSections = ["students", "coursework", "question-bank"] as const;
type ExtraSection = (typeof extraSections)[number];
const isExtraSection = (value: string): value is ExtraSection => extraSections.includes(value as ExtraSection);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseId, section } = await params;
  if (isLiveMode()) {
    const tab = section?.[0] === "semester" ? "Semester Preparation" : sectionLabels[sections.find((s) => s === section?.[0]) ?? "progress"][0];
    return { title: `${tab} · Instructor` };
  }
  const course = courses.find((c) => c.id === courseId);
  const tab = section?.[0] === "semester" ? "Semester Preparation" : sectionLabels[sections.find((s) => s === section?.[0]) ?? "progress"][0];
  return {
    title: course
      ? `${course.title[0]} · ${tab} · Instructor`
      : "Course not found",
  };
}
async function CourseContent({ params }: Props) {
  const { courseId, section } = await params;
  // Live courses come from the API with the same tabs as the demo; tabs without an endpoint show an empty state.
  if (isLiveMode()) {
    const tab = section?.[0] ?? "progress";
    if ((section?.length ?? 0) > 1 || (tab !== "semester" && !sections.includes(tab as CourseSection) && !isExtraSection(tab))) notFound();
    return <LiveInstructorCourse courseId={decodeURIComponent(courseId)} section={tab as CourseSection | "semester" | ExtraSection} />;
  }
  const course = courses.find((c) => c.id === courseId);
  const tab = section?.[0] ?? "progress";
  if (
    !course ||
    (section?.length ?? 0) > 1 ||
    (tab !== "semester" && !sections.includes(tab as CourseSection) && !isExtraSection(tab))
  )
    notFound();
  return (
    <InstructorCourse
      key={`${course.id}:${tab}`}
      id={course.id}
      section={tab as CourseSection | "semester" | ExtraSection}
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
