"use client";

import { usePathname } from "next/navigation";
import { InstructorPortalLayout } from "@/features/instructor/portal/context";
import { isLiveMode } from "@/services/api-mode";
import { InstructorLiveProvider } from "./session";
import { DataBanner } from "./topbar";
import { instructorDataKind } from "./data-kind";

/** Live mode keeps the Notch portal chrome and signs the instructor in against the API. */
export function InstructorModeLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (!isLiveMode()) return <InstructorPortalLayout>{children}</InstructorPortalLayout>;
  return <InstructorLiveProvider>
    <InstructorPortalLayout live><Banner kind={instructorDataKind(path)} />{children}</InstructorPortalLayout>
  </InstructorLiveProvider>;
}

function Banner({ kind }: { kind: "real" | "simulated" | null }) {
  return kind ? <DataBanner kind={kind} /> : null;
}
