"use client";

import { usePathname } from "next/navigation";
import { AdvisorLayout, useAdvisorLocale } from "@advisor/components/advisor-layout";
import { DataBanner, LiveSessionProvider } from "@/features/student/live/workspace";
import { isLiveMode } from "@/services/api-mode";

/** Advisor screens that read the Notch backend in live mode (caseload, student view); the rest keep sample data. */
const ADVISOR_LIVE = ["/advisor/ad2", "/advisor/ad3"];

/** Live mode keeps the Notch advisor shell and adds a Real data or Simulated banner per screen. */
export function AdvisorModeLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (!isLiveMode()) return <AdvisorLayout>{children}</AdvisorLayout>;
  return <LiveSessionProvider requiredRole="advisor">
    <AdvisorLayout live><AdvisorBanner real={ADVISOR_LIVE.includes(path)} />{children}</AdvisorLayout>
  </LiveSessionProvider>;
}

function AdvisorBanner({ real }: { real: boolean }) {
  const { lang } = useAdvisorLocale();
  return <DataBanner kind={real ? "real" : "simulated"} language={lang} />;
}
