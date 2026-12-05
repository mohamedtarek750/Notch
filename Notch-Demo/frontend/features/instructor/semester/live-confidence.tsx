"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useInstructor } from "@/features/instructor/portal/context";
import { SectionTitle } from "@/features/instructor/portal/ui";
import { DataChip } from "@/features/instructor/live/topbar";
import { api } from "@/services/api-client";
import type { ConfidenceConcept, ConfidenceOverview, ConfidenceState } from "@/services/api-types";
import { errorText } from "./live-model";

const states: Record<ConfidenceState["status"], { copy: [string, string]; tone: "progress" | "warning" | "success" | "danger" }> = {
  scoring: { copy: ["Scoring", "جارٍ تقييم الثقة"], tone: "progress" },
  needs_approval: { copy: ["Needs approval", "بحاجة إلى اعتماد"], tone: "warning" },
  awaiting_publication: { copy: ["Awaiting publication", "بانتظار النشر"], tone: "progress" },
  published: { copy: ["Published", "منشور"], tone: "success" },
  rejected: { copy: ["Rejected", "مرفوض"], tone: "danger" },
};

const failures: Record<string, [string, string]> = {
  no_source_evidence: ["No readable, approved source evidence was available for scoring.", "لم تتوفر أدلة مصدرية معتمدة ومقروءة لتقييم الثقة."],
  rate_limited: ["Scoring reached the model usage limit.", "بلغ تقييم الثقة حد استخدام النموذج."],
  invalid_output: ["The model did not return a valid score.", "لم يُرجع النموذج درجة ثقة صالحة."],
  invalid_extraction: ["The extraction result could not be read for scoring.", "تعذّرت قراءة نتيجة الاستخراج لتقييم الثقة."],
  provider_unconfigured: ["The AI model is unavailable for scoring.", "نموذج الذكاء الاصطناعي غير متاح لتقييم الثقة."],
  provider_busy: ["The AI model was busy during scoring.", "كان نموذج الذكاء الاصطناعي مشغولًا أثناء تقييم الثقة."],
  provider_quota: ["The AI provider's usage quota was reached.", "بلغ مزوّد الذكاء الاصطناعي حد الاستخدام."],
  provider_slow: ["The AI model took too long to score this concept.", "استغرق نموذج الذكاء الاصطناعي وقتًا طويلًا لتقييم هذا المفهوم."],
  provider_unavailable: ["The AI provider was unavailable during scoring.", "لم يكن مزوّد الذكاء الاصطناعي متاحًا أثناء تقييم الثقة."],
  policy_unavailable: ["The scoring policy was unavailable.", "لم تكن سياسة تقييم الثقة متاحة."],
  forbidden: ["The instructor no longer has access to score this extraction.", "لم يعد المدرّس يملك صلاحية تقييم هذا الاستخراج."],
  scoring_interrupted: ["Scoring was interrupted before a result was saved.", "انقطع تقييم الثقة قبل حفظ النتيجة."],
  scoring_not_available: ["This extraction was saved before confidence scoring was available.", "حُفظ هذا الاستخراج قبل توفر تقييم الثقة."],
};

export function useCourseConfidence(courseId: string, enabled: boolean) {
  const [overview, setOverview] = useState<ConfidenceOverview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const lastRead = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const read = ++lastRead.current;
    try {
      const result = await api.confidence(courseId);
      if (read !== lastRead.current) return;
      setOverview(result);
      setError(null);
    } catch (cause) {
      if (read === lastRead.current) setError(cause);
    }
  }, [courseId, enabled]);
  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    return () => { window.clearTimeout(first); ++lastRead.current; };
  }, [refresh]);
  const pending = overview?.concepts.some(c => c.status === "scoring" || c.status === "awaiting_publication");
  useEffect(() => {
    if (!enabled || !pending) return;
    let stopped = false;
    let timer: number;
    const schedule = () => {
      if (!stopped) timer = window.setTimeout(() => { void refresh().then(schedule); }, 4000);
    };
    schedule();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [enabled, pending, refresh]);
  async function saveThreshold(value: number) {
    const stored = await api.saveConfidenceThreshold(courseId, value);
    ++lastRead.current;
    setOverview(current => current && { ...current, ...stored });
    await refresh();
    return stored;
  }
  return { overview, error, refresh, saveThreshold };
}

export function ConfidenceThreshold({ courseId, confidence, online }: {
  courseId: string; confidence: ReturnType<typeof useCourseConfidence>; online: boolean;
}) {
  const { t, num } = useInstructor();
  const id = `threshold-${courseId}`;
  const [draft, setDraft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const saved = confidence.overview?.threshold;
  const value = draft ?? saved ?? 80;
  const disabled = !online || busy || saved === undefined;

  async function save() {
    if (disabled || value === saved) return;
    setBusy(true);
    setFailure("");
    setNotice("");
    try {
      const result = await confidence.saveThreshold(value);
      setDraft(null);
      setNotice(t("Threshold saved.", "حُفظ حد الاعتماد."));
      if (result.publish_error) setFailure(result.publish_error);
    } catch (error) {
      const message = errorText(error);
      setFailure(t(message.en, message.ar));
    } finally {
      setBusy(false);
    }
  }

  return <form className="rounded-xl border border-ai/25 bg-ai-soft/40 p-3" onSubmit={e => { e.preventDefault(); void save(); }}>
    <div className="mb-1 flex items-center justify-between gap-2 text-sm font-medium">
      <label htmlFor={id}>{t("Auto-approval threshold", "حد الاعتماد التلقائي")}</label>
      <DataChip kind="real" />
    </div>
    <div className="flex items-center gap-3">
      <input id={id} type="range" min={0} max={100} value={value} disabled={disabled} onChange={e => {
        setDraft(Number(e.target.value)); setFailure(""); setNotice("");
      }} className="w-full accent-[var(--color-ai)]" aria-describedby={`${id}-hint`} />
      <span className="tabular-nums text-sm">{num(value)}%</span>
    </div>
    <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
      {t("This threshold applies to future evaluations. Concepts already awaiting review will still need your decision.",
        "ينطبق هذا الحد على التقييمات المستقبلية. وتظل المفاهيم قيد المراجعة بحاجة إلى قرارك.")}
    </p>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" type="submit" disabled={disabled || value === saved}>
        {busy ? t("Saving…", "جارٍ الحفظ…") : t("Save threshold", "حفظ الحد")}
      </Button>
      {notice && <span role="status" className="text-xs text-success">{notice}</span>}
    </div>
    {failure && <p role="alert" className="mt-2 text-xs text-danger">{failure}</p>}
    {!!confidence.error && <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-danger">
      <span>{t("Confidence settings could not be loaded.", "تعذّر تحميل إعدادات الثقة.")}</span>
      <Button size="sm" variant="outline" type="button" disabled={!online} onClick={() => void confidence.refresh()}>{t("Retry", "إعادة المحاولة")}</Button>
    </div>}
  </form>;
}

export function ConfidenceBadge({ status }: { status: ConfidenceState["status"] }) {
  const { t } = useInstructor();
  const state = states[status];
  return <Badge tone={state.tone}>{t(...state.copy)}</Badge>;
}

export function ConfidenceScore({ concept }: { concept: ConfidenceState }) {
  const { t, num } = useInstructor();
  const issue = concept.scoring_error && failures[concept.scoring_error];
  return (
    <>
      {concept.confidence != null && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden="true" className="h-2 w-16 overflow-hidden rounded-full bg-muted">
          <span className={`block h-full rounded-full ${concept.status === "published" ? "bg-success" : "bg-warning"}`}
            style={{ width: `${concept.confidence}%` }} />
        </span>
        <span>{t("AI confidence", "ثقة الذكاء الاصطناعي")} <strong className="tabular-nums text-foreground" dir="ltr">{num(concept.confidence)}%</strong></span>
      </p>}
      {concept.scoring_error && <p className="text-xs text-warning-ink">
        {issue ? t(issue[0], issue[1]) : t("The engine could not score this concept.", "تعذّر على المحرك تقييم هذا المفهوم.")}
      </p>}
      {concept.applied_threshold != null && <p className="text-xs text-muted-foreground">
        {t("Applied threshold", "الحد المطبق")} {num(concept.applied_threshold)}%
      </p>}
      {!!concept.attempt_number && <p className="text-xs text-muted-foreground">
        {t("Evaluation attempts", "محاولات التقييم")} {num(concept.attempt_number)}
      </p>}
    </>
  );
}

export function ConfidenceActions({ courseId, concept, online, onChanged }: {
  courseId: string; concept: ConfidenceConcept; online: boolean; onChanged: () => Promise<void> | void;
}) {
  const { t } = useInstructor();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [justification, setJustification] = useState("");
  const proposalId = concept.proposal_id;
  if (!proposalId || concept.status !== "needs_approval") return null;
  const override = concept.override_available === true;
  const ready = online && !busy && (override ? !!justification.trim() : concept.confidence != null);

  async function decide(decision: "approve" | "reject") {
    if (!proposalId || !ready) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.decideConfidence(courseId, proposalId, concept.id, decision, override ? justification.trim() : undefined);
      await onChanged();
    } catch (cause) {
      const reason = errorText(cause);
      setError(t(reason.en, reason.ar));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-1">
    {override && <label className="block text-sm">
      {t("Override justification (required)", "مبرر التجاوز (مطلوب)")}
      <textarea className="mt-1 block w-full rounded-xl border bg-background p-2" rows={2}
        required maxLength={500} value={justification} onChange={e => setJustification(e.target.value)} />
    </label>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => void decide("approve")} disabled={!ready}>
        {t("Approve", "اعتماد")}
      </Button>
      <Button size="sm" variant="ghost" className="text-danger" onClick={() => void decide("reject")} disabled={!ready}>
        {t("Reject", "رفض")}
      </Button>
    </div>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>;
}

export function ConceptConfidenceReview({ courseId, overview, error, online, onChanged }: {
  courseId: string; overview: ConfidenceOverview | null; error: unknown; online: boolean; onChanged: () => Promise<void>;
}) {
  const { t } = useInstructor();
  const waiting = overview?.concepts.filter(c => c.status !== "published" && c.status !== "rejected") ?? [];
  const audited = overview?.concepts.filter(c => c.history?.length) ?? [];
  if (!waiting.length && !audited.length && !overview?.publish_error && !error) return null;
  return <Card className="p-5 sm:p-6">
    <SectionTitle title={t("Concept approval", "اعتماد المفاهيم")} />
    {!!error && <p role="alert" className="mb-3 text-sm text-danger">
      {t("Concept approval status could not be loaded.", "تعذّر تحميل حالة اعتماد المفاهيم.")}{" "}
      <Button size="sm" variant="outline" disabled={!online} onClick={() => void onChanged()}>{t("Retry", "إعادة المحاولة")}</Button>
    </p>}
    {overview?.publish_error && <p role="alert" className="mb-3 text-sm text-danger">{overview.publish_error}</p>}
    <ul className="space-y-3">
      {waiting.map(concept => <li key={`${concept.proposal_id}:${concept.id}`} className="space-y-2 rounded-xl border p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold" lang="en" dir="ltr">{concept.label.en}</p>
            <p className="w-fit text-sm text-muted-foreground" lang="ar" dir="rtl">{concept.label.ar}</p>
          </div>
          <ConfidenceBadge status={concept.status} />
        </div>
        <ConfidenceScore concept={concept} />
        <ConfidenceActions courseId={courseId} concept={concept} online={online} onChanged={onChanged} />
      </li>)}
    </ul>
    {!!audited.length && <details className="mt-4 rounded-xl border p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("Recent evaluation and approval history", "سجل التقييم والاعتماد الأخير")}</summary>
      <ul className="mt-2 space-y-2">
        {audited.map(concept => <li key={`${concept.proposal_id}:${concept.id}`} className="text-sm">
          <strong>{t(concept.label.en, concept.label.ar)}</strong>
          <ul className="ms-4 text-muted-foreground">
            {concept.history?.map((entry, index) => <li key={`${entry.occurred_at}:${index}`}>
              {t(...(historyLabels[entry.kind] ?? ["Recorded activity", "نشاط مسجل"]))}
              {" · "}<time dateTime={entry.occurred_at} dir="ltr">{entry.occurred_at.slice(0, 10)}</time>
            </li>)}
          </ul>
        </li>)}
      </ul>
    </details>}
  </Card>;
}

const historyLabels: Record<string, [string, string]> = {
  evaluation: ["Evaluation attempt", "محاولة تقييم"],
  automatic_approval: ["Automatic approval", "اعتماد تلقائي"],
  approve: ["Instructor approval", "اعتماد المدرس"],
  reject: ["Instructor rejection", "رفض المدرس"],
  override_approve: ["Override approval", "اعتماد بالتجاوز"],
  override_reject: ["Override rejection", "رفض بالتجاوز"],
  graph_release: ["Published", "نُشر"],
};
