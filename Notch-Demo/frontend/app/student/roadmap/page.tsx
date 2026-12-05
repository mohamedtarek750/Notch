import type { Metadata } from "next";
import { StudentRoadmap } from "@/features/student/roadmap/roadmap";
import { RoadmapDemoNotice } from "@/features/student/roadmap/demo-notice";
import { isLiveMode } from "@/services/api-mode";
export const metadata: Metadata = { title: "Roadmap" };
export default function Page() {
  return isLiveMode() ? <StudentRoadmap /> : <RoadmapDemoNotice />;
}
