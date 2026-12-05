import type { Metadata } from "next";
import { StudentDashboard } from "@/features/student/dashboard/dashboard";
export const metadata: Metadata = { title: "Dashboard" };
export default function Page() {
  return <StudentDashboard />;
}
