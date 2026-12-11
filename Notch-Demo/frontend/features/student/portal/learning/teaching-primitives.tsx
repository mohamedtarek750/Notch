"use client";

import { plotPresentation } from "./plot-presentation";
import { useLearningSession } from "./session";
import styles from "./learning-page.module.css";
import { revealedPrimitives } from "./teaching-timeline";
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

const DIAGRAM_CELL = { width: 112, height: 72 };
/** A whiteboard: labelled shapes on a 6 × 4 grid joined by arrows. Labels are SVG text, never markup. */
function TeachingDiagram({ part }: { part: Extract<TeachingPrimitive, { kind: "diagram" }> }) {
  const { t } = useLearningSession();
  const centre = (index: number) => ({ x: part.shapes[index].x * DIAGRAM_CELL.width + DIAGRAM_CELL.width / 2, y: part.shapes[index].y * DIAGRAM_CELL.height + DIAGRAM_CELL.height / 2 });
  // Crop the drawing to the grid cells the shapes use, so a single row of shapes is not lost in empty space.
  const columns = part.shapes.map(shape => shape.x), rows = part.shapes.map(shape => shape.y);
  const left = Math.min(...columns) * DIAGRAM_CELL.width, top = Math.min(...rows) * DIAGRAM_CELL.height;
  const viewBox = `${left} ${top} ${(Math.max(...columns) + 1) * DIAGRAM_CELL.width - left} ${(Math.max(...rows) + 1) * DIAGRAM_CELL.height - top}`;
  const description = part.arrows.length
    ? part.arrows.map(([from, to]) => `${part.shapes[from].label} → ${part.shapes[to].label}`).join("; ")
    : part.shapes.map(shape => shape.label).join("; ");
  return <figure className={styles.whiteboard} dir="ltr">
    <svg viewBox={viewBox} role="img" aria-label={`${part.title}: ${description}`}>
      <defs><marker id={`arrow-${part.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className={styles.whiteboardArrowHead} /></marker></defs>
      {part.arrows.map(([from, to], index) => {
        const a = centre(from), b = centre(to);
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const trim = 40;
        return <line key={index} x1={a.x + (b.x - a.x) * trim / length} y1={a.y + (b.y - a.y) * trim / length}
          x2={b.x - (b.x - a.x) * trim / length} y2={b.y - (b.y - a.y) * trim / length}
          className={styles.whiteboardArrow} markerEnd={`url(#arrow-${part.id})`} />;
      })}
      {part.shapes.map((shape, index) => {
        const { x, y } = centre(index);
        return <g key={index} className={styles.whiteboardShape} data-shape={shape.shape}>
          {shape.shape === "circle"
            ? <ellipse cx={x} cy={y} rx="48" ry="26" />
            : <rect x={x - 50} y={y - 24} width="100" height="48" rx={shape.shape === "note" ? 2 : 10} />}
          <text x={x} y={y + 4} textAnchor="middle">{shape.label.length > 18 ? `${shape.label.slice(0, 17)}…` : shape.label}</text>
          <title>{shape.label}</title>
        </g>;
      })}
    </svg>
    <figcaption className="sr-only">{t("Whiteboard", "السبورة")}: {description}</figcaption>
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
    case "code": return <pre className={styles.codeBlock} dir="ltr" aria-label={part.title}><code>{part.lines.join("\n")}</code></pre>;
    case "diagram": return <TeachingDiagram part={part} />;
    case "slider": return <div className="space-y-2"><label className="block text-sm" htmlFor={`teaching-${part.id}`}>{part.title}: <output>{part.value}</output></label><input id={`teaching-${part.id}`} type="range" min={part.min} max={part.max} step={part.step} value={part.value} disabled={disabled} onChange={event => onSlider(part.id, Number(event.target.value))} onPointerUp={event => onCommit(part.id, Number(event.currentTarget.value))} onKeyUp={event => onCommit(part.id, Number(event.currentTarget.value))} onBlur={event => onCommit(part.id, Number(event.currentTarget.value))} className="w-full accent-violet-400" /><div className="flex justify-between text-xs text-muted-foreground"><span>{part.min}</span><span>{part.max}</span></div></div>;
  }
}

export function TeachingPrimitives({ canvas, disabled, onSlider, onCommit, revealed = Number.POSITIVE_INFINITY }: {
  canvas: ComposableTeachingCanvas; disabled: boolean;
  onSlider: (id: string, value: number) => void; onCommit: (id: string, value: number) => void;
  revealed?: number;
}) {
  const { t } = useLearningSession();
  const kinds = canvas.primitives.map(part => part.kind);
  const related = !!canvas.variables?.length && ["expression", "table", "plot"].every(kind => kinds.filter(k => k === kind).length === 1)
    && kinds.every(kind => ["expression", "table", "plot", "slider"].includes(kind));
  return <div className="grid gap-3 sm:grid-cols-2" data-composition={related ? "related" : "flow"} data-testid="composable-teaching-canvas" aria-label="Interactive teaching canvas">
    {revealedPrimitives(canvas, revealed).map(({ part, index }) => <section key={part.id} data-reveal={part.reveal ?? 0} className={`${styles.revealed} ${part.kind === "diagram" || part.kind === "code" ? "sm:col-span-2" : ""} rounded-xl border bg-background/80 p-4 ${canvas.active === index ? "border-violet-400" : "border-violet-500/30"}`}>
      <h3 className={`mb-3 font-semibold ${part.highlighted ? "text-amber-300" : "text-violet-300"}`}>{part.title}</h3><Primitive part={part} onSlider={onSlider} onCommit={onCommit} disabled={disabled} />
      {part.note && <p className={styles.annotation}><span className="sr-only">{t("Note", "ملاحظة")}: </span>{part.note}</p>}
    </section>)}
  </div>;
}
