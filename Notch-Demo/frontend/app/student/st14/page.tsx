import { isLiveMode } from "@/services/api-mode";
import { LiveExamScreen } from "@/features/student/live/exams";
import { StudentExamReadiness } from "@/features/student/student-exam-readiness";

export default function StudentST14Page() {
  return isLiveMode() ? <LiveExamScreen kind="readiness" /> : <StudentExamReadiness />;
}
