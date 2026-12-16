"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronsLeft, ListChecks, ListTree, Lock } from "lucide-react";
import type { Bilingual } from "@/services/api-types";
import type { LearningRoadmapGroup, LearningStep } from "./learning-steps";
import { ROADMAP_STATE, roadmapState, type RoadmapState } from "./roadmap-state";
import styles from "./learning-page.module.css";

type T = (en: string, ar: string) => string;

/** A marker on the roadmap's timeline line: a check when mastered, a filled dot while learning, a ring otherwise. */
function Marker({ state, small = false }: { state: RoadmapState; small?: boolean }) {
  return <span className={styles.marker} data-state={state} data-small={small || undefined} aria-hidden="true">{state === "mastered" && <Check />}</span>;
}

/**
 * The lecture roadmap: the lecture's real concepts and sub-concepts in order. Each shows whether it is mastered
 * (from graded evidence only), being learned, or not started; the current step is highlighted.
 */
export function LectureRoadmap({ t, text, heading, groups, steps, currentStep, at, loading, onSelect, onHide, onShow, foundations, footer }: {
  t: T; text: (value: Bilingual) => string; heading: string;
  groups: LearningRoadmapGroup[]; steps: LearningStep[]; currentStep: LearningStep | null; at: number; loading: boolean;
  onSelect: (step: LearningStep) => void; onHide: () => void; onShow: () => void;
  foundations?: ReactNode; footer?: ReactNode;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const states = groups.map(({ key, node }) => roadmapState(node, currentStep?.groupKey === key, node.sub_concepts));
  const mastered = states.filter(state => state === "mastered").length;
  const stepButton = (step: LearningStep | undefined, label: ReactNode, className: string, extra: Record<string, string> = {}) => step &&
    <button type="button" className={className} aria-current={currentStep?.key === step.key ? "step" : undefined} onClick={() => onSelect(step)} {...extra}>{label}</button>;

  return <nav className={styles.roadmap} aria-label={t("Lecture roadmap", "خريطة المحاضرة")}>
    <button type="button" className={styles.rail} onClick={onShow} aria-label={t("Show roadmap", "إظهار خريطة المحاضرة")} title={t("Show roadmap", "إظهار خريطة المحاضرة")} data-testid="show-roadmap"><ListTree size={18} aria-hidden="true" /></button>
    <div className={styles.panelBody}>
      <div className={styles.cardHead}>
        <h2>{heading}</h2>
        <button type="button" className={styles.iconButton} onClick={onHide} aria-label={t("Hide roadmap", "إخفاء الخريطة")} title={t("Hide roadmap", "إخفاء الخريطة")} data-testid="hide-roadmap"><ChevronsLeft aria-hidden="true" className="rtl:-scale-x-100" /></button>
      </div>
      {groups.length > 0 && <div className={styles.progressBlock}>
        <p><span>{t("Lecture progress", "تقدّم المحاضرة")}</span><span>{t(`${mastered} of ${groups.length} concepts mastered`, `${mastered} من ${groups.length} مفاهيم متقنة`)}</span></p>
        <progress aria-label={t("Concepts mastered", "المفاهيم المتقنة")} max={groups.length} value={mastered} />
      </div>}
      {loading && <p className={styles.progress} role="status">{t("Loading the lecture…", "جارٍ تحميل المحاضرة…")}</p>}
      <ol className={styles.conceptList}>
        {groups.map(({ key, node }, index) => {
          const state = states[index];
          const nodeSteps = steps.filter(step => step.groupKey === key);
          const current = currentStep?.groupKey === key;
          const open = expanded[key] ?? current;
          const children = [...new Map(node.sub_concepts.map(sub => [sub.concept_id, sub])).values()];
          const explanation = nodeSteps.find(step => !step.via && step.phase === "explanation");
          const check = nodeSteps.find(step => !step.via && step.phase === "understanding-check");
          const name = text(node.label);
          return <li key={key} className={styles.conceptItem} data-state={state} data-current={current || undefined}>
            <div className={styles.conceptRow}>
              <Marker state={state} />
              {stepButton(explanation, <>
                <span className={styles.conceptName}><bdi>{name}</bdi></span>
                <small className={styles.conceptStatus} data-state={state}>{state === "mastered" && <Check aria-hidden="true" />}{t(...ROADMAP_STATE[state])}</small>
                {node.state === "locked" && <small className={styles.conceptFlag}><Lock aria-hidden="true" />{t("Review a prerequisite first", "راجع متطلباً سابقاً أولاً")}</small>}
                {current && at >= 0 && <small className={styles.stepOf}>{t(`Step ${at + 1} of ${steps.length}`, `الخطوة ${at + 1} من ${steps.length}`)}</small>}
              </>, styles.conceptButton)}
              <button type="button" className={styles.expandButton} aria-expanded={open} onClick={() => setExpanded({ ...expanded, [key]: !open })}
                aria-label={t(`Steps in ${node.label.en}`, `خطوات ${node.label.ar || node.label.en}`)}><ChevronDown aria-hidden="true" /></button>
            </div>
            {open && <ol className={styles.subList}>
              {children.map(sub => {
                const subSteps = nodeSteps.filter(step => step.via === node.concept_id && step.concept.concept_id === sub.concept_id);
                const subState = roadmapState(sub, currentStep?.via === node.concept_id && currentStep.concept.concept_id === sub.concept_id);
                return <li key={`${key}:sub:${sub.concept_id}`} data-state={subState}>
                  <Marker state={subState} small />
                  {stepButton(subSteps.find(step => step.phase === "explanation"), <bdi>{text(sub.label)}</bdi>, styles.subButton, { "data-state": subState })}
                  {stepButton(subSteps.find(step => step.phase === "understanding-check"), <ListChecks aria-hidden="true" />, styles.subCheck,
                    { "aria-label": t(`Understanding check: ${sub.label.en}`, `اختبار الفهم: ${sub.label.ar || sub.label.en}`), title: t("Understanding check", "اختبار الفهم") })}
                </li>;
              })}
              {check && <li data-state="check">
                <span className={styles.checkMark} aria-hidden="true"><ListChecks /></span>
                {stepButton(check, children.length ? t("Whole-concept understanding check", "اختبار فهم المفهوم بالكامل") : t("Understanding check", "اختبار الفهم"), styles.subButton)}
              </li>}
            </ol>}
          </li>;
        })}
      </ol>
      {foundations}
      {footer}
    </div>
  </nav>;
}

