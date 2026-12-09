import type { Metadata } from "next";
import { AssessmentCenter } from "@/features/instructor/qbank/assessments";

export const metadata: Metadata = { title: "Assessment Center" };

export default async function Page({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const { course } = await searchParams;
  return <AssessmentCenter courseId={course} />;
}
