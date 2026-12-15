"use client";

import { useState } from "react";
import { ChevronDown, Link2, Play } from "lucide-react";
import type { Bilingual, ConceptState, WarningLevel } from "@/services/api-types";
import { BAND, WARNING, pick, type Language } from "./strings";
import styles from "./learning-page.module.css";

type T = (en: string, ar: string) => string;
/** One prerequisite of the open concept, from the knowledge graph and (when loaded) the readiness check. */
export type PrerequisiteRow = {
  concept: ConceptState;
  /** A gap the readiness check found (advice only; nothing is locked). */
  warning: WarningLevel | null;
  /** The readiness reason, shown on the prerequisite it is about. */
  reason?: string;
  /** "check": a short prerequisite check (graded); "open": open the prerequisite here; "link": taught in another course. */
  review: { kind: "check" } | { kind: "open" } | { kind: "link"; href: string } | null;
};

const NOTE: Record<string, readonly [string, string]> = {
  mastered: ["You have mastered this. Review it any time.", "أتقنت هذا المتطلب، ويمكنك مراجعته في أي وقت."],
  developing: ["Still developing. A quick review can help here.", "ما زال قيد التطور، وقد تفيدك مراجعة سريعة هنا."],
  new: ["Not practised yet. Review it if it feels unfamiliar.", "لم تتدرّب عليه بعد. راجعه إن بدا لك غير مألوف."],
};

/** The open concept's prerequisites: name, mastery and why it matters now, with a Review action. Compact when many. */
export function PrerequisiteCard({ t, text, language, rows, disabled, onReview }: {
  t: T; text: (value: Bilingual) => string; language: Language; rows: PrerequisiteRow[]; disabled: boolean;
  onReview: (row: PrerequisiteRow) => void;
}) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const [first, ...rest] = rows;
  const item = (row: PrerequisiteRow) => {
    const name = text(row.concept.label);
    const band = row.concept.evidence_band;
    const note = row.reason ?? t(...NOTE[band === "mastered" ? "mastered" : band === "developing" ? "developing" : "new"]);
    return <div key={row.concept.concept_id} className={styles.prereq} data-warning={row.warning ?? undefined}>
      <span className={styles.prereqIcon} aria-hidden="true"><Link2 /></span>
      <div className={styles.prereqBody}>
        <p className={styles.prereqTitle}>{t("Prerequisite", "متطلب سابق")}: <b><bdi>{name}</bdi></b>
          <span className={styles.bandChip} data-band={band}>{pick(BAND[band] ?? BAND.not_assessed, language)}</span>
          {row.warning && <span className={styles.bandChip} data-band="warning">{pick(WARNING[row.warning], language)}</span>}</p>
        <p className={styles.prereqText}>{note}</p>
      </div>
      {row.review?.kind === "link"
        ? <a className={styles.reviewButton} href={row.review.href}><Play aria-hidden="true" className="rtl:-scale-x-100" />{t("Review", "راجع")}</a>
        : row.review && <button type="button" className={styles.reviewButton} disabled={disabled} onClick={() => onReview(row)}
          aria-label={row.review.kind === "check" ? t(`Review prerequisite: ${row.concept.label.en} (short check)`, `راجع المتطلب السابق: ${name} (فحص قصير)`) : t(`Review prerequisite: ${row.concept.label.en}`, `راجع المتطلب السابق: ${name}`)}>
          <Play aria-hidden="true" className="rtl:-scale-x-100" />{t("Review", "راجع")}</button>}
    </div>;
  };
  // The most pressing prerequisite stands alone; the others, when shown, share one quieter list.
  return <section className={styles.prereqs} aria-label={t("Prerequisites", "المتطلبات السابقة")} data-testid="prerequisites" data-expanded={all || undefined}>
    {item(first)}
    {all && rest.length > 0 && <div className={styles.prereqList}>{rest.map(item)}</div>}
    {rest.length > 0 && <button type="button" className={styles.prereqMore} aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? t("Show fewer", "اعرض أقل") : t(`All prerequisites (${rows.length})`, `كل المتطلبات السابقة (${rows.length})`)}<ChevronDown aria-hidden="true" /></button>}
  </section>;
}
