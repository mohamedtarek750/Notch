"use client";

import { usePathname } from "next/navigation";
import { InstructorPortalLayout } from "@/features/instructor/portal/context";
import { isLiveMode } from "@/services/api-mode";
import { InstructorLiveProvider } from "./session";
import { DataBanner } from "./topbar";

/** Screens fed by the Django API in live mode get a "Real data" banner; mixed screens mark each section
 * themselves; every other screen keeps its demo content under a "Simulated" banner. */
const REAL = [/^\/instructor\/concepts\/[^/]+$/, /^\/instructor\/courses(\/[^/]+(\/[^/]+)?)?$/, /^\/instructor\/approvals$/, /^\/instructor\/graph$/, /^\/instructor\/question-bank$/];
const MIXED = [/^\/instructor$/, /^\/instructor\/dashboard$/, /^\/instructor\/settings$/, /^\/instructor\/semester(?:\/lectures\/[^/]+)?$/, /^\/instructor\/coursework$/];
const dataKind = (path: string) => REAL.some(re => re.test(path)) ? "real" : MIXED.some(re => re.test(path)) ? null : "simulated";

/** Live mode keeps the Notch portal chrome and signs the instructor in against the API. */
export function InstructorModeLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (!isLiveMode()) return <InstructorPortalLayout>{children}</InstructorPortalLayout>;
  return <InstructorLiveProvider>
    <InstructorPortalLayout live><Banner kind={dataKind(path)} />{children}</InstructorPortalLayout>
  </InstructorLiveProvider>;
}

function Banner({ kind }: { kind: "real" | "simulated" | null }) {
  return kind ? <DataBanner kind={kind} /> : null;
}
