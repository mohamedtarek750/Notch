"use client";

import Link from "next/link";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Bilingual, ResumeDestination } from "@/services/api-types";
import { resumeView } from "./resume";

/** Resume Learning: a saved, server-validated place, or an explained fallback when it is no longer valid. */
export function ResumeAction({ resume, t, text, compact = false, className = "" }: { resume: ResumeDestination; t: (en: string, ar: string) => string; text: (value: Bilingual) => string; compact?: boolean; className?: string }) {
  const view = resumeView(resume, t, text);
  return <div data-testid="resume-learning" data-available={view.available} className={`rounded-xl border p-3 ${view.available ? "border-primary/30 bg-primary/5" : "border-warning/40 bg-warning-soft/40"} ${className}`}>
    <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><History className="size-4" aria-hidden="true" />{view.available ? t("Continue where you left off", "تابع من حيث توقفت") : t("Previous activity", "النشاط السابق")}</p>
    <p className={`mt-1 ${compact ? "text-sm" : "font-medium"}`}><bdi>{view.headline}</bdi></p>
    {view.detail && <p className="mt-1 text-xs text-muted-foreground">{view.detail}</p>}
    <Button asChild size="sm" variant={view.available ? "default" : "outline"} className="mt-3 min-h-10"><Link href={view.href}>{view.action}</Link></Button>
  </div>;
}
