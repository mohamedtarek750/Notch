import type { Metadata } from "next";
import { isLiveMode } from "@/services/api-mode";
import { SemesterPrep } from "@/features/instructor/semester/semester-prep";
import { LiveSemesterPrep } from "@/features/instructor/semester/live-semester";

export const metadata: Metadata = { title: "Semester Preparation" };

/** Live mode reads and saves through the Notch API (D46); the demo keeps the session-only simulation. */
export default function Page() {
  return isLiveMode() ? <LiveSemesterPrep /> : <SemesterPrep />;
}
