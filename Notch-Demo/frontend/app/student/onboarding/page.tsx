import type { Metadata } from "next";
import { LiveStudentOnboarding } from "@/features/student/live/onboarding";
import { StudentOnboarding } from "@/features/student/student-onboarding";
import { isLiveMode } from "@/services/api-mode";

export const metadata: Metadata = { title: "Student onboarding | NOTCH" };

export default function StudentOnboardingPage() {
  return isLiveMode() ? <LiveStudentOnboarding /> : <StudentOnboarding />;
}
