"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { LABS, normalizeParams, type LabFrame as Frame, type LabId, type LabParams } from "@/services/labs";
import { useLearningSession } from "./session";
import styles from "./learning-page.module.css";

const COLORS = ["text-violet-400", "text-amber-400", "text-emerald-400"];
const number = (value: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 4 }).format(value);

/** All series of a frame on one pair of axes. Points are the lab's own deterministic output. */
function FramePlot({ frame, title }: { frame: Frame; title: string }) {
  const { language } = useLearningSession();
  const all = [...frame.series.flatMap(series => series.points), ...frame.markers.map(marker => marker.point)];
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const pad = (min: number, max: number) => min === max ? [min - 1, max + 1] : [min - (max - min) * 0.05, max + (max - min) * 0.05];
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs)), [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const mapX = (v: number) => 44 + 340 * (v - x0) / (x1 - x0);
  const mapY = (v: number) => 216 - 192 * (v - y0) / (y1 - y0);
  const label = (words: { en: string; ar: string }) => language === "ar" ? words.ar : words.en;
  return <figure className={styles.plot} dir="ltr">
    <svg viewBox="0 0 410 250" role="img" aria-label={title}>
      <path d="M44 24V216H384" className={styles.plotAxis} />
      {y0 < 0 && y1 > 0 && <path d={`M44 ${mapY(0)}H384`} className={styles.plotGrid} />}
      {x0 < 0 && x1 > 0 && <path d={`M${mapX(0)} 24V216`} className={styles.plotGrid} />}
      <text x="40" y={mapY(y1) + 4} textAnchor="end">{number(y1)}</text><text x="40" y={mapY(y0)} textAnchor="end">{number(y0)}</text>
      <text x={mapX(x0)} y="234" textAnchor="middle">{number(x0)}</text><text x={mapX(x1)} y="234" textAnchor="middle">{number(x1)}</text>
      {frame.series.map((series, i) => <polyline key={series.id} points={series.points.map(([x, y]) => `${mapX(x)},${mapY(y)}`).join(" ")}
        fill="none" stroke="currentColor" strokeWidth={i === 0 ? 2.5 : 1.75} strokeDasharray={i === 0 ? undefined : "6 4"} className={COLORS[i % COLORS.length]} />)}
      {frame.markers.map((marker, i) => <circle key={i} cx={mapX(marker.point[0])} cy={mapY(marker.point[1])} r="5" className={styles.plotPoint}><title>{`${label(marker.label)}: (${number(marker.point[0])}, ${number(marker.point[1])})`}</title></circle>)}
    </svg>
    <figcaption className="flex flex-wrap gap-3">{frame.series.map((series, i) => <span key={series.id} className={COLORS[i % COLORS.length]}>{i === 0 ? "━" : "╍"} {label(series.label)}</span>)}</figcaption>
  </figure>;
}

/** One instructor-enabled lab. It runs only in the browser: no value is sent unless the learner asks the teacher
 * (Phase 8 reports only that the lab was used, once, by its id). */
export function LabPanel({ id, disabled, onAsk, onUse }: { id: LabId; disabled: boolean; onAsk: (text: string) => void;
  /** Called once, on the learner's first change of a control or frame (Phase 8 lab_interaction "used"). */
  onUse?: () => void }) {
  const { t, language } = useLearningSession();
  const lab = LABS[id];
  const locale = language === "ar" ? "ar" : "en";
  const [params, setParams] = useState<LabParams>(() => normalizeParams(lab.params));
  const [index, setIndex] = useState(0);
  const frames = useMemo(() => lab.run(params), [lab, params]);
  const current = Math.min(index, frames.length - 1);
  const frame = frames[current];
  const description = lab.describe(frame, current, locale);
  const label = (words: { en: string; ar: string }) => locale === "ar" ? words.ar : words.en;
  const uid = useId();
  const used = useRef(false);
  const markUsed = () => { if (!used.current) { used.current = true; onUse?.(); } };
  const change = (name: string, value: number | string) => { markUsed(); setParams(previous => normalizeParams(lab.params, { ...previous, [name]: value })); setIndex(0); };
  const step = (to: number) => { markUsed(); setIndex(to); };
  return <section className={`${styles.lab} space-y-3`} aria-label={label(lab.title)} data-testid={`lab-${id}`}>
    <h3 className="font-semibold">{label(lab.title)}</h3>
    <p className="text-sm text-muted-foreground">{label(lab.summary)}</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {/* htmlFor: without it the label would name the <output> (its first labelable child), not the control. */}
      {lab.params.map(param => <label key={param.name} htmlFor={`${uid}-${param.name}`} className="block space-y-1 text-sm">
        <span>{label(param.label)}{param.kind === "number" && <>: <output>{number(params[param.name] as number)}</output></>}</span>
        {param.kind === "choice"
          ? <select id={`${uid}-${param.name}`} value={params[param.name] as string} onChange={event => change(param.name, event.target.value)} className="w-full rounded-lg border bg-background px-2 py-1.5">
              {param.options.map(option => <option key={option.value} value={option.value}>{label(option.label)}</option>)}
            </select>
          : <input id={`${uid}-${param.name}`} type="range" min={param.min} max={param.max} step={param.step} value={params[param.name] as number}
              onChange={event => change(param.name, Number(event.target.value))} className="w-full accent-violet-400" />}
      </label>)}
    </div>
    <FramePlot frame={frame} title={`${label(lab.title)}. ${description}`} />
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-5">
      {frame.readings.map(reading => <div key={reading.label.en}><dt className="text-xs text-muted-foreground">{label(reading.label)}</dt><dd className="font-mono" dir="ltr">{number(reading.value)}</dd></div>)}
    </dl>
    <p role="status" className="text-sm">{description}</p>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={current === 0} onClick={() => step(current - 1)}>{t("Previous frame", "الإطار السابق")}</Button>
      <span className="text-sm text-muted-foreground">{t("Frame", "الإطار")} {current + 1} / {frames.length}</span>
      <Button size="sm" variant="outline" disabled={current === frames.length - 1} onClick={() => step(current + 1)}>{t("Next frame", "الإطار التالي")}</Button>
      <Button size="sm" disabled={disabled} onClick={() => onAsk(t(`In the ${lab.title.en}: ${lab.describe(frame, current, "en")} Can you explain what this shows?`,
        `في ${lab.title.ar}: ${lab.describe(frame, current, "ar")} هل يمكنك شرح ما يوضحه هذا؟`))}>{t("Ask the teacher about this", "اسأل المدرّس عن هذا")}</Button>
    </div>
  </section>;
}
