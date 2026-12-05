"use client";

import Link from "next/link";
import { ArrowRight, MessageCircleQuestion } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { Bilingual, ConceptState, EvidenceBand, LearningReadiness, NextActivity, WarningLevel } from "@/services/api-types";
import { ACTIVITY, BAND, BAND_NOTE, UI, WARNING, reasonText } from "./strings";
import { PanelStatus } from "./panel-status";
import { useLearningSession as useLiveSession } from "./session";

export type Remote<T> = { data: T | null; loading: boolean; error: unknown; retry: () => void };

const BAND_TONE: Record<EvidenceBand, "neutral" | "outline" | "progress" | "success"> = { not_assessed: "neutral", insufficient_evidence: "outline", developing: "progress", mastered: "success" };
const WARNING_TONE: Record<WarningLevel, "danger" | "warning" | "neutral"> = { significant: "danger", minor: "warning", low_confidence: "neutral" };

export function BandBadge({ band }: { band: EvidenceBand }) {
  const { tp } = useLiveSession();
  return <Badge tone={BAND_TONE[band]} data-testid="evidence-band" data-band={band}>{tp(BAND[band])}</Badge>;
}

export function WarningBadge({ level }: { level: WarningLevel }) {
  const { tp } = useLiveSession();
  return <Badge tone={WARNING_TONE[level]} data-testid="warning-level" data-level={level}>{tp(WARNING[level])}</Badge>;
}

/** Mastery estimate with its backend evidence band and confidence wording. The percentage is hidden until assessed. */
export function MasterySummary({ concept }: { concept: ConceptState }) {
  const { t, tp } = useLiveSession();
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2"><BandBadge band={concept.evidence_band} />
      {concept.evidence_band !== "not_assessed" && <span className="text-base tabular-nums">{t("Mastery (estimate)", "الإتقان (تقدير)")}: {Math.round(concept.p_mastery * 100)}%</span>}
    </div>
    <p className="text-sm text-muted-foreground">{tp(BAND_NOTE[concept.evidence_band])} · {t("Evidence", "الدليل")}: <span className="tabular-nums">{concept.n_evidence}</span></p>
  </div>;
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card as="section" className="space-y-3 p-4" aria-label={title}>
    <h3 className="text-base font-semibold">{title}</h3>
    {children}
  </Card>;
}

export function AssistPanel({ courseId, concept, readiness, next, progress, progressLoading, onFollowNext, offline, unlocks }: {
  courseId: string; concept: ConceptState | null; progressLoading: boolean; readiness: Remote<LearningReadiness>; next: Remote<NextActivity>;
  progress: { done: number; total: number } | null; onFollowNext: (next: NextActivity) => void; offline: boolean; unlocks: Bilingual[];
}) {
  const { t, tp, text, language } = useLiveSession();
  const gaps = readiness.data?.prerequisites.filter(p => p.warning_level) ?? [];
  return <aside aria-label={t("Learning context", "سياق التعلّم")} className="space-y-4">
    <h2 className="text-xl font-semibold">{t("Learning context", "سياق التعلّم")}</h2>

    <Block title={t("Mastery", "الإتقان")}>
      {concept ? <><p className="text-base font-medium">{text(concept.label)}</p><MasterySummary concept={concept} /></>
        : <PanelStatus loading={false} error={null} empty />}
    </Block>

    <Block title={tp(UI.prerequisiteReadiness)}>
      <PanelStatus loading={readiness.loading && !readiness.data} error={readiness.error} onRetry={readiness.retry} empty={!concept} emptyText={tp(UI.noReadiness)} />
      {readiness.data && (readiness.data.prerequisites.length
        ? <ul className="space-y-2">{readiness.data.prerequisites.map(p => <li key={p.concept_id} className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span>{text(p.label)}{p.depth === 2 && <span className="text-sm text-muted-foreground"> · {tp(UI.depthTwo)}</span>}</span>
          <span className="flex flex-wrap gap-1"><BandBadge band={p.evidence_band} />{p.warning_level && <WarningBadge level={p.warning_level} />}</span>
        </li>)}</ul>
        : <p className="text-base text-muted-foreground">{t("No prerequisites", "لا توجد متطلبات سابقة")}</p>)}
    </Block>

    <Block title={t("Prerequisites to review", "متطلبات تحتاج مراجعة")}>
      {readiness.data ? gaps.length
        ? <ul className="list-disc space-y-1 ps-5 text-base">{gaps.map(p => <li key={p.concept_id}>{text(p.label)}</li>)}</ul>
        : <p className="text-base text-muted-foreground">{t("Prerequisites look ready", "المتطلبات السابقة جاهزة")}</p>
        : <PanelStatus loading={readiness.loading} error={null} empty={!concept} emptyText={tp(UI.noReadiness)} />}
    </Block>

    {!!unlocks.length && <Block title={t("Unlocks", "يفتح لك")}>
      <ul className="list-disc space-y-1 ps-5 text-base" data-testid="route-unlocks">{unlocks.map(label => <li key={label.en}>{text(label)}</li>)}</ul>
    </Block>}

    <Block title={t("Suggested next step", "الخطوة التالية المقترحة")}>
      <PanelStatus loading={next.loading && !next.data} error={next.error} onRetry={next.retry} empty={!next.data && !next.loading && !next.error} />
      {next.data && <div className="space-y-2" data-testid="next-activity" data-activity={next.data.activity}>
        <p className="text-base"><Badge tone="brand">{tp(ACTIVITY[next.data.activity])}</Badge> <span className="font-medium">{text(next.data.label)}</span></p>
        <p className="text-base text-muted-foreground">{reasonText(next.data.reason_code, next.data.reason, language)}</p>
        {next.data.reactive && <p className="text-sm text-muted-foreground">{tp(UI.reactive)}</p>}
        {next.data.objective_id !== next.data.original_target.objective_id && <p className="text-sm text-muted-foreground">{tp(UI.originalGoal)}: {text(next.data.original_target.label)}</p>}
        <Button size="sm" disabled={offline} onClick={() => onFollowNext(next.data!)}>{t("Continue", "متابعة")}<ArrowRight className="rtl:-scale-x-100" aria-hidden="true" /></Button>
      </div>}
    </Block>

    <Block title={t("Course progress", "تقدم المقرر")}>
      {progress ? <><Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} tone="success" aria-label={t("Course progress", "تقدم المقرر")} />
        <p className="text-base tabular-nums">{progress.done} / {progress.total} {t("complete", "مكتمل")}</p></>
        : <PanelStatus loading={progressLoading} error={null} empty={!progressLoading} emptyText="—" />}
    </Block>

    <Block title={t("Tutor", "المدرّس الذكي")}>
      <p className="text-base text-muted-foreground">{t("Answers come from approved course material. Conversations are not saved.", "تأتي الإجابات من مواد المقرر المعتمدة. لا تُحفظ المحادثات.")}</p>
      <Button asChild size="sm" variant="outline"><Link href={`/student/chatbot?course=${encodeURIComponent(courseId)}`}><MessageCircleQuestion aria-hidden="true" />{t("Ask the assistant", "اسأل المساعد")}</Link></Button>
    </Block>
  </aside>;
}
