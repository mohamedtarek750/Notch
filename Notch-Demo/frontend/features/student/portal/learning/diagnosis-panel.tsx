"use client";

import { useState } from "react";
import { api } from "@/services/api-client";
import type { ConceptState, DiagnosisAction, DiagnosisEpisode } from "@/services/api-types";
import { diagnosisView } from "./diagnosis-state";
import styles from "./learning-page.module.css";
import { ApiFeedback, useLearningSession as useLiveSession } from "./session";

/**
 * Phase 5 check panel: names the server-owned episode state and offers its actions. Practice for the
 * episode happens in the page's understanding check (bound to the episode); nothing here decides.
 */
export function DiagnosisPanel({ courseId, episode, disabled, onEpisode, onReturn, onNested, onPractise }: {
  courseId: string; episode: DiagnosisEpisode; disabled?: boolean;
  onEpisode: (episode: DiagnosisEpisode) => void; onReturn: () => void;
  onNested: (prerequisite: ConceptState) => void; onPractise: () => void;
}) {
  const { t } = useLiveSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const view = diagnosisView(episode);

  async function act(action: DiagnosisAction) {
    if (busy) return;
    setBusy(true); setError(null);
    try { onEpisode(await api.diagnosisAction(courseId, episode.id, action)); } catch (e) { setError(e); } finally { setBusy(false); }
  }

  return <div className={styles.warning} role="status" data-testid="prerequisite-check" data-stage={episode.stage}>
    <strong>{t(...view.headline)}</strong>
    <div>{t(...view.detail)}</div>
    <div>{t("Original goal", "الهدف الأصلي")}: <bdi dir="ltr">{episode.target.label?.en}</bdi>{episode.depth === 2 && <> · {t("second level", "المستوى الثاني")}</>}</div>
    <ApiFeedback error={error} t={t} />
    <div className={styles.actions}>
      {view.controls.includes("practice") && <button type="button" disabled={disabled} onClick={onPractise}>{t("Answer questions", "أجب عن الأسئلة")}</button>}
      {view.controls.includes("evaluate") && <button type="button" disabled={busy || disabled || !view.canEvaluate} onClick={() => { void act("evaluate"); }} data-testid="diagnosis-evaluate">{t("See the result", "اعرض النتيجة")}</button>}
      {view.controls.includes("reassess") && <button type="button" disabled={busy || disabled} onClick={() => { void act("reassess"); }}>{t("Check again", "أعد الفحص")}</button>}
      {view.controls.includes("exit") && <button type="button" disabled={busy || disabled} onClick={() => { void act("exit"); }}>{t("Leave the check", "غادر الفحص")}</button>}
      {view.controls.includes("return") && <button type="button" onClick={onReturn}>{t("Return", "عودة")}: <bdi dir="ltr">{episode.target.label?.en}</bdi></button>}
    </div>
    {episode.stage !== "closed" && !!episode.nested_candidates.length && <div className={styles.actions}>
      {episode.nested_candidates.map(candidate => <button key={candidate.objective_id} type="button" disabled={busy || disabled} onClick={() => onNested(candidate)}>
        {t("Check its prerequisite first", "افحص متطلبه السابق أولاً")}: <bdi dir="ltr">{candidate.label.en}</bdi>
      </button>)}
    </div>}
  </div>;
}
