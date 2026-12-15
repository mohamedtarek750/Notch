"use client";

import { MathText } from "./math-text";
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
      <polyline points={part.points.map(([x,y]) => `${mapX(x)},${mapY(y)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" pathLength={1000} className={`${styles.boardStroke} ${styles.plotLine}`} />
      {part.points.map(([x,y], i) => <circle key={i} cx={mapX(x)} cy={mapY(y)} r={i === part.points.length - 1 ? 5 : 3.5} tabIndex={0} role="img" aria-label={`x: ${number(x)}, y: ${number(y)}`} className={styles.plotPoint}><title>{`x: ${number(x)} · y: ${number(y)}`}</title></circle>)}
    </svg>
    <figcaption>{t("● Provided data points · hover or focus for coordinates", "● نقاط البيانات المقدّمة · مرّر أو ركّز لعرض الإحداثيات")}</figcaption>
  </figure>;
}

const DIAGRAM_CELL = { width: 150, height: 96 };
/** Marker colours of the board, used in turn (a shape keeps its colour across reveal steps). */
const INKS = 6;
/** A curved stroke from a to b, bowed to one side like a hand-drawn arrow. */
function arrowPath(a: { x: number; y: number }, b: { x: number; y: number }, trim: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  const start = { x: a.x + ux * trim, y: a.y + uy * trim }, end = { x: b.x - ux * trim, y: b.y - uy * trim };
  const bow = Math.min(28, length * .12);
  const control = { x: (start.x + end.x) / 2 - uy * bow, y: (start.y + end.y) / 2 + ux * bow };
  return `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}`;
}
/** A whiteboard: labelled shapes on a 6 × 4 grid joined by arrows, drawn as if by hand. Labels are SVG text, never markup. */
function TeachingDiagram({ part }: { part: Extract<TeachingPrimitive, { kind: "diagram" }> }) {
  const { t } = useLearningSession();
  const centre = (index: number) => ({ x: part.shapes[index].x * DIAGRAM_CELL.width + DIAGRAM_CELL.width / 2, y: part.shapes[index].y * DIAGRAM_CELL.height + DIAGRAM_CELL.height / 2 });
  // Crop the drawing to the grid cells the shapes use, so a single row of shapes is not lost in empty space.
  const columns = part.shapes.map(shape => shape.x), rows = part.shapes.map(shape => shape.y);
  const left = Math.min(...columns) * DIAGRAM_CELL.width, top = Math.min(...rows) * DIAGRAM_CELL.height;
  const viewBox = `${left - 8} ${top - 8} ${(Math.max(...columns) + 1) * DIAGRAM_CELL.width - left + 16} ${(Math.max(...rows) + 1) * DIAGRAM_CELL.height - top + 16}`;
  const description = part.arrows.length
    ? part.arrows.map(([from, to]) => `${part.shapes[from].label} → ${part.shapes[to].label}`).join("; ")
    : part.shapes.map(shape => shape.label).join("; ");
  const sketch = `sketch-${part.id}`;
  return <figure className={styles.whiteboard} dir="ltr">
    <svg viewBox={viewBox} role="img" aria-label={`${part.title}: ${description}`}>
      <defs>
        {/* A slight wobble on every stroke, so shapes look drawn rather than typeset. */}
        <filter id={sketch} x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" /><feDisplacementMap in="SourceGraphic" scale="2.6" /></filter>
        <marker id={`arrow-${part.id}`} viewBox="0 0 12 12" refX="10" refY="6" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M1 1.5L10.5 6L1 10.5" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={styles.whiteboardArrowHead} /></marker>
      </defs>
      {part.arrows.map(([from, to], index) => <path key={index} d={arrowPath(centre(from), centre(to), 58)} filter={`url(#${sketch})`} pathLength={1000}
        className={`${styles.whiteboardArrow} ${styles.boardStroke}`} markerEnd={`url(#arrow-${part.id})`} />)}
      {part.shapes.map((shape, index) => {
        const { x, y } = centre(index);
        const outline = shape.shape === "circle"
          ? <ellipse cx={x} cy={y} rx="62" ry="32" pathLength={1000} />
          : <rect x={x - 64} y={y - 30} width="128" height="60" rx={shape.shape === "note" ? 3 : 14} pathLength={1000} />;
        return <g key={index} className={styles.whiteboardShape} data-shape={shape.shape} data-ink={index % INKS}>
          <g filter={`url(#${sketch})`} className={styles.boardStroke}>{outline}</g>
          <text x={x} y={y + 7} textAnchor="middle">{shape.label.length > 18 ? `${shape.label.slice(0, 17)}…` : shape.label}</text>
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
    case "expression": return <p className={styles.boardExpression}><MathText expression={part.expression} className={styles.mathPill} /></p>;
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

export function TeachingPrimitives({ canvas, disabled, onSlider, onCommit, revealed = Number.POSITIVE_INFINITY, heading }: {
  canvas: ComposableTeachingCanvas; disabled: boolean;
  onSlider: (id: string, value: number) => void; onCommit: (id: string, value: number) => void;
  revealed?: number;
  /** The board's handwritten title (the concept being taught). */
  heading?: string;
}) {
  const { t } = useLearningSession();
  const kinds = canvas.primitives.map(part => part.kind);
  const related = !!canvas.variables?.length && ["expression", "table", "plot"].every(kind => kinds.filter(k => k === kind).length === 1)
    && kinds.every(kind => ["expression", "table", "plot", "slider"].includes(kind));
  // A light whiteboard in every theme: the teacher writes on it in coloured marker, one item after another.
  return <div role="group" className={styles.board} data-composition={related ? "related" : "flow"} data-testid="composable-teaching-canvas" aria-label={t("Interactive teaching canvas", "سبورة التدريس التفاعلية")}>
    {heading && <p className={styles.boardTitle} aria-hidden="true">{heading}</p>}
    <div className={styles.boardItems}>
      {revealedPrimitives(canvas, revealed).map(({ part, index }) => <section key={part.id} data-reveal={part.reveal ?? 0} data-ink={index % INKS} data-kind={part.kind}
        data-active={canvas.active === index || undefined} className={`${styles.revealed} ${styles.boardItem}`}>
        <h3 className={styles.boardItemTitle} data-highlighted={part.highlighted || undefined}><bdi>{part.title}</bdi></h3>
        <Primitive part={part} onSlider={onSlider} onCommit={onCommit} disabled={disabled} />
        {part.note && <p className={styles.annotation}><span aria-hidden="true" className={styles.annotationArrow}>↳</span><span className="sr-only">{t("Note", "ملاحظة")}: </span><bdi>{part.note}</bdi></p>}
      </section>)}
    </div>
  </div>;
}
