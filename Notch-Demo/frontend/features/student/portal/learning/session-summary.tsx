"use client";

import Link from "next/link";
import type { Bilingual, SessionSummary } from "@/services/api-types";
import type { Remote } from "./assist-panel";
import { PanelStatus } from "./panel-status";
import { actionLabel, actionTarget, summaryRows } from "./session-summary-state";
import styles from "./learning-page.module.css";

/** Phase 6 session summary: persisted evidence only. Reaching the last step never marks the session complete. */
export function SessionSummaryPanel({ summary, t, text, onOpen, onClose }: {
  summary: Remote<SessionSummary>; t: (en: string, ar: string) => string; text: (value: Bilingual) => string;
  onOpen: (conceptId: string, phase: "explanation" | "understanding-check") => void; onClose: () => void;
}) {
  const data = summary.data;
  return <section data-testid="session-summary" aria-labelledby="session-summary-title">
    <h1 id="session-summary-title">{t("Session summary", "ملخص الجلسة")}{data && <> · <bdi>{data.lecture.title}</bdi></>}</h1>
    {!data ? <PanelStatus loading={summary.loading} error={summary.error} onRetry={summary.retry} empty={false} emptyText="" /> : <>
      <p className={styles.lead}>{t("This summary comes from your recorded answers and checks. The session is not marked complete: no completion rule has been approved.", "يأتي هذا الملخص من إجاباتك وفحوصك المسجلة. لا تُعلَّم الجلسة مكتملة لعدم اعتماد قاعدة إكمال.")}</p>
      <dl className={styles.summaryGrid}>{summaryRows(data, t).map(row => <div key={row.key} data-testid={`summary-${row.key}`}>
        <dt>{row.label}</dt><dd><strong>{row.count}</strong> / {row.of}</dd><p>{row.hint}</p>
      </div>)}</dl>
      <h2>{t("Learning gaps", "فجوات التعلّم")}</h2>
      {data.unresolved_gaps.length ? <ul className={styles.summaryList}>{data.unresolved_gaps.map(gap => <li key={gap.episode_id}>
        <bdi>{text(gap.prerequisite.label)}</bdi> → <bdi>{text(gap.target.label)}</bdi>
        <span className={styles.summaryTag}>{gap.pending_reassessment ? t("Confirmed gap · re-check pending", "فجوة مؤكدة · إعادة الفحص معلّقة") : t("Confirmed gap · check left", "فجوة مؤكدة · تُرك الفحص")}</span>
      </li>)}</ul> : <p>{t("No confirmed prerequisite gaps in this session.", "لا توجد فجوات مؤكدة في متطلبات هذه الجلسة.")}</p>}
      <h2>{t("Recommended next", "الخطوات المقترحة")}</h2>
      {data.recommended_actions.length ? <ul className={styles.summaryList}>{data.recommended_actions.map(action => {
        const target = actionTarget(action);
        const label = actionLabel(action, t, text);
        return <li key={`${action.kind}:${action.concept.objective_id}`}>{target.inPage
          ? <button type="button" onClick={() => onOpen(target.conceptId, target.phase)}>{label}</button>
          : <Link href={target.href}>{label}</Link>}</li>;
      })}</ul> : <p>{t("Nothing specific is recommended from the current evidence.", "لا توجد خطوة محددة مقترحة من الأدلة الحالية.")}</p>}
      <div className={styles.actions}><button type="button" onClick={onClose}>{t("Back to the session", "العودة إلى الجلسة")}</button></div>
    </>}
  </section>;
}
