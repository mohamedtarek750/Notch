import { LivePracticeSession, StudentPracticeSession } from "@/features/student/student-practice-session";
import { isLiveMode } from "@/services/api-mode";

export default async function StudentPracticePage({ searchParams }: { searchParams: Promise<{ courseId?: string; conceptId?: string }> }) {
  const params = await searchParams;
  if (isLiveMode()) return <LivePracticeSession courseId={params.courseId} objectiveId={params.conceptId} />;
  return <StudentPracticeSession conceptId={params.conceptId ?? "PY-REC"} />;
}
