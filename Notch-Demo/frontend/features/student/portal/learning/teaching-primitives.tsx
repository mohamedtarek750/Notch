"use client";

import { plotPresentation } from "./plot-presentation";
import { useLearningSession } from "./session";
import styles from "./learning-page.module.css";
import type { ComposableTeachingCanvas, TeachingPrimitive } from "@/services/api-types";

function TeachingPlot({ part }: { part: Extract<TeachingPrimitive, { kind: "plot" }> }) {
  const { t } = useLearningSession();
  const { mapX, mapY, ticksX, ticksY } = plotPresentation(part.points);
  const number = (value: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 4 }).format(value);
  return <figure className={styles.plot} dir="ltr">
    <svg viewBox="0 0 410 264" role="img" aria-label={`${part.title}: ${part.points.map(p => `(${p.join(", ")})`).join("; ")}`}>
      {ticksX.map(v => <g key={`x:${v}`}><path d={`M${mapX(v)} 24V218`} className={styles.plotGrid} /><text x={mapX(v)} y="238" textAnchor="middle">{number(v)}</text></g>)}
      {ticksY.map(v => <g key={`y:${v}`}><path d={`M48 ${mapY(v)}H372`} className={styles.plotGrid} /><text x="39" y={mapY(v) + 4} textAnchor="end">{number(v)}</text></g>)}
      <path d="M48 24V218H372" className={styles.plotAxis} />
      <text x="390" y="222">x</text><text x="45" y="14">y</text>
      <polyline points={part.points.map(([x,y]) => `${mapX(x)},${mapY(y)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-violet-400" />
      {part.points.map(([x,y], i) => <circle key={i} cx={mapX(x)} cy={mapY(y)} r={i === part.points.length - 1 ? 5 : 3.5} tabIndex={0} role="img" aria-label={`x: ${number(x)}, y: ${number(y)}`} className={styles.plotPoint}><title>{`x: ${number(x)} · y: ${number(y)}`}</title></circle>)}
    </svg>
    <figcaption>{t("● Provided data points · hover or focus for coordinates", "● نقاط البيانات المقدّمة · مرّر أو ركّز لعرض الإحداثيات")}</figcaption>
  </figure>;
}

function Primitive({ part, onSlider, onCommit, disabled }: {
  part: TeachingPrimitive; onSlider: (id: string, value: number) => void;
  onCommit: (id: string, value: number) => void; disabled: boolean;
}) {
  switch (part.kind) {
    case "expression": return <p className="overflow-x-auto rounded-lg bg-background p-4 text-center font-mono text-xl">{part.expression}</p>;
    case "plot": return <TeachingPlot part={part} />;
    case "graph": return <div className="space-y-3"><div className="flex flex-wrap gap-2">{part.nodes.map((node, i) => <span key={i} className="rounded-full border border-violet-400/50 bg-violet-500/10 px-3 py-2">{node}</span>)}</div><ul className="text-sm text-muted-foreground">{part.edges.map(([a,b], i) => <li key={i}>{part.nodes[a]} → {part.nodes[b]}</li>)}</ul></div>;
    case "array": return <ol className="flex flex-wrap gap-2">{part.values.map((value, i) => <li key={i} className="min-w-12 rounded-lg border border-violet-400/40 bg-violet-500/10 p-2 text-center"><span className="block text-xs text-muted-foreground">{i}</span>{value}</li>)}</ol>;
    case "table":
    case "matrix": return <div className="overflow-x-auto"><table className="w-full border-collapse text-center text-sm"><caption className="sr-only">{part.title}</caption><tbody>{part.rows.map((row, i) => <tr key={i}>{row.map((value, j) => <td key={j} className="border border-violet-400/30 p-2">{value}</td>)}</tr>)}</tbody></table></div>;
    case "slider": return <div className="space-y-2"><label className="block text-sm" htmlFor={`teaching-${part.id}`}>{part.title}: <output>{part.value}</output></label><input id={`teaching-${part.id}`} type="range" min={part.min} max={part.max} step={part.step} value={part.value} disabled={disabled} onChange={event => onSlider(part.id, Number(event.target.value))} onPointerUp={event => onCommit(part.id, Number(event.currentTarget.value))} onKeyUp={event => onCommit(part.id, Number(event.currentTarget.value))} onBlur={event => onCommit(part.id, Number(event.currentTarget.value))} className="w-full accent-violet-400" /><div className="flex justify-between text-xs text-muted-foreground"><span>{part.min}</span><span>{part.max}</span></div></div>;
  }
}

export function TeachingPrimitives({ canvas, disabled, onSlider, onCommit }: {
  canvas: ComposableTeachingCanvas; disabled: boolean;
  onSlider: (id: string, value: number) => void; onCommit: (id: string, value: number) => void;
}) {
  const kinds = canvas.primitives.map(part => part.kind);
  const related = !!canvas.variables?.length && ["expression", "table", "plot"].every(kind => kinds.filter(k => k === kind).length === 1)
    && kinds.every(kind => ["expression", "table", "plot", "slider"].includes(kind));
  return <div className="grid gap-3 sm:grid-cols-2" data-composition={related ? "related" : "flow"} data-testid="composable-teaching-canvas" aria-label="Interactive teaching canvas">
    {canvas.primitives.map((part, index) => <section key={part.id} className={`rounded-xl border bg-background/80 p-4 ${canvas.active === index ? "border-violet-400" : "border-violet-500/30"}`}>
      <h3 className={`mb-3 font-semibold ${part.highlighted ? "text-amber-300" : "text-violet-300"}`}>{part.title}</h3><Primitive part={part} onSlider={onSlider} onCommit={onCommit} disabled={disabled} />
    </section>)}
  </div>;
}
