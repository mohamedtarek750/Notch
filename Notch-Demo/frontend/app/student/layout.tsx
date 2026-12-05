import { Suspense } from "react";
import { StudentModeLayout } from "@/features/student/live/workspace";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-background p-8">
          <div className="h-12 w-48 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <StudentModeLayout>{children}</StudentModeLayout>
    </Suspense>
  );
}
