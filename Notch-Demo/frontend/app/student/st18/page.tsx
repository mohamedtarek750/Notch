import { StudentSettings } from "@/features/student/student-settings";
import { LiveStudentPreferences } from "@/features/student/live/preferences";
import { isLiveMode } from "@/services/api-mode";

export default function StudentST18Page() {
  return isLiveMode() ? <LiveStudentPreferences /> : <StudentSettings />;
}
