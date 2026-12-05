import type { Metadata } from "next";
import { StudentConsent } from "@/features/student/student-consent";
import { LiveStudentConsent } from "@/features/student/live/consent";
import { isLiveMode } from "@/services/api-mode";

export const metadata: Metadata = {
  title: "Consent & Privacy | Notch",
  description: "Review the Notch consent and privacy information.",
};

export default function StudentConsentPage() {
  return isLiveMode() ? <LiveStudentConsent /> : <StudentConsent />;
}
