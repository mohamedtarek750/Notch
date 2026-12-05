import { isLiveMode } from "@/services/api-mode";
import { LiveExamScreen } from "@/features/student/live/exams";
import { StudentPostTest } from "@/features/student/student-post-test";

export default function StudentST19Page() {
  return isLiveMode() ? <LiveExamScreen kind="posttest" /> : <StudentPostTest />;
}
