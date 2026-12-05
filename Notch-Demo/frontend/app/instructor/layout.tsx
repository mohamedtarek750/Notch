import { Suspense } from "react";
import { InstructorModeLayout } from "@/features/instructor/live/mode-layout";

/** Fixes the simulated role for every screen under /instructor. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-background p-8">
          <div className="h-12 w-48 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <InstructorModeLayout>{children}</InstructorModeLayout>
    </Suspense>
  );
}
