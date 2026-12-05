
import type { Metadata } from "next";
import { StudentPreferences } from "@/features/student/student-preferences";
import { LiveStudentPreferences } from "@/features/student/live/preferences";
import { isLiveMode } from "@/services/api-mode";

export const metadata: Metadata = {
  title: "Learning Preferences | Notch",
  description: "Customize your Notch learning and language preferences.",
};

export default function StudentPreferencesPage() {
  return isLiveMode() ? <LiveStudentPreferences firstAccess /> : <StudentPreferences />;
}
