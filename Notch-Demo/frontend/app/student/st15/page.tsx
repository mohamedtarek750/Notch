import { isLiveMode } from "@/services/api-mode";
import { LiveExamScreen } from "@/features/student/live/exams";
import { StudentTimedMockQuiz } from "@/features/student/student-timed-mock-quiz";

export default function StudentST15Page() {
  return isLiveMode() ? <LiveExamScreen kind="mock" /> : <StudentTimedMockQuiz />;
}
