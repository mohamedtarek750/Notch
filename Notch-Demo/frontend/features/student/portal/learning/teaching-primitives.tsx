"use client";

import type { ComposableTeachingCanvas, TeachingPrimitive } from "@/services/api-types";

function Primitive({ part, onSlider, onCommit, disabled }: {
  part: TeachingPrimitive; onSlider: (id: string, value: number) => void;
  onCommit: (id: string, value: number) => void; disabled: boolean;
}) {
  switch (part.kind) {
    case "expression": return <p className="overflow-x-auto rounded-lg bg-background p-4 text-center font-mono text-xl">{part.expression}</p>;
    case "plot": {
      const xs = part.points.map(p => p[0]), ys = part.points.map(p => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const points = part.points.map(([x, y]) => `${16 + 268 * (x - minX) / (maxX - minX || 1)},${154 - 138 * (y - minY) / (maxY - minY || 1)}`).join(" ");
      return <svg viewBox="0 0 300 170" role="img" aria-label={`${part.title}: ${part.points.map(p => `(${p.join(", ")})`).join("; ")}`} className="w-full rounded-lg bg-background">
        <path d="M16 16V154H284" fill="none" stroke="currentColor" className="text-muted-foreground" />
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="3" className="text-violet-400" />
        {points.split(" ").map((point, i) => <circle key={i} cx={Number(point.split(",")[0])} cy={Number(point.split(",")[1])} r="4" className="fill-violet-400" />)}
      </svg>;
    }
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
  return <div className="grid gap-3 sm:grid-cols-2" data-testid="composable-teaching-canvas" aria-label="Interactive teaching canvas">
    {canvas.primitives.map((part, index) => <section key={part.id} className={`rounded-xl border bg-background/80 p-4 ${canvas.active === index ? "border-violet-400" : "border-violet-500/30"}`}>
      <h3 className={`mb-3 font-semibold ${part.highlighted ? "text-amber-300" : "text-violet-300"}`}>{part.title}</h3><Primitive part={part} onSlider={onSlider} onCommit={onCommit} disabled={disabled} />
    </section>)}
  </div>;
}
