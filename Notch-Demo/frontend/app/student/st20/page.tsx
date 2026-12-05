import { isLiveMode } from "@/services/api-mode";
import { LiveExamScreen } from "@/features/student/live/exams";
import { StudentSurvey } from "@/features/student/student-survey";

export default function StudentST20Page() {
  return isLiveMode() ? <LiveExamScreen kind="survey" /> : <StudentSurvey />;
}
