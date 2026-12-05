import { createElement, useState, type ComponentType } from "react";

export type Mode = "guided" | "exploratory" | "challenge";
type Cell = "tp" | "fn" | "fp" | "tn";
type Counts = Record<Cell, number>;
export type Block = { id: string; version: number; modes: Mode[] } & (
  | { kind: "explanation" | "worked_example" | "guided_exercise"; payload: { sections: string[] } }
  | { kind: "visual_explanation"; payload: { labels: string[]; edges: [number, number][]; alternative: string } }
  | { kind: "simulation"; payload: Counts }
  | { kind: "practice_checkpoint"; payload: Record<string, never> }
);
export type Action =
  | { type: "adjust"; cell: Cell; value: number }
  | { type: "predict"; answer: number[] | "undefined" }
  | { type: "advance" | "reset" | "complete" };
export type ActivityState = {
  counts: Counts | null; recall: [number, number] | null; visible: boolean;
  feedback: string; shown: number; completed: boolean; canComplete: boolean;
  snapshot: unknown; event: string;
};
export type RendererProps = {
  block: Block; state: ActivityState | null; mode: Mode; busy: boolean;
  send: (action: Action) => void; checkpoint: (outcome: string) => void; outcome: string;
};

export const labels: Record<Block["kind"], string> = {
  explanation: "Explanation", visual_explanation: "Visual explanation", worked_example: "Worked example",
  guided_exercise: "Guided exercise", simulation: "Recall simulation", practice_checkpoint: "Practice checkpoint",
};

const cells: Record<Cell, string> = {
  tp: "True positives", fn: "False negatives", fp: "False positives", tn: "True negatives",
};

function CellInput({ cell, value, busy, send }: {
  cell: Cell; value: number; busy: boolean; send: RendererProps["send"];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className={cell === "tp" || cell === "fn" ? "relevant cell" : "cell"}>
    <span>{cells[cell]}</span>
    <input type="number" min={0} max={1000} step={1} value={draft ?? value} readOnly={busy}
      onChange={(event) => {
        const input = event.currentTarget;
        if (input.value && input.validity.valid) {
          setDraft(null);
          send({ type: "adjust", cell, value: input.valueAsNumber });
        } else setDraft(input.value);
      }}
      onBlur={() => setDraft(null)}
    />
    <small>{cell === "tp" || cell === "fn" ? "Actual positive · used in recall" : "Actual negative"}</small>
  </label>;
}

function RecallSimulation({ state, mode, send, busy }: RendererProps) {
  if (!state?.counts) return null;
  return <>
    {mode === "guided" && <p className="instruction">Focus on the actual-positive row. True positives are detections. False negatives are misses.</p>}
    {mode === "exploratory" && <p className="instruction">Change one count and observe whether it changes recall.</p>}
    {mode === "challenge" && <p className="instruction">Predict recall as a fraction before revealing the result.</p>}
    <table>
      <caption>Confusion matrix</caption>
      <thead><tr><td /><th scope="col">Predicted positive</th><th scope="col">Predicted negative</th></tr></thead>
      <tbody>{([
        ["Actual positive", "tp", "fn"], ["Actual negative", "fp", "tn"],
      ] as const).map(([name, ...row]) => <tr key={name}><th scope="row">{name}</th>
        {row.map((cell) => <td key={cell}><CellInput
          cell={cell} value={state.counts![cell]} busy={busy || state.completed} send={send} /></td>)}
      </tr>)}</tbody>
    </table>
    {mode === "challenge" && !state.completed && <form className="prediction" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      send({ type: "predict", answer: [Number(fields.get("numerator")), Number(fields.get("denominator"))] });
    }}>
      <label>Numerator<input name="numerator" type="number" required min={0} max={2000} /></label>
      <label>Denominator<input name="denominator" type="number" required min={1} max={2000} /></label>
      <button disabled={busy}>Check prediction</button>
      <button type="button" disabled={busy} onClick={() => send({ type: "predict", answer: "undefined" })}>Predict undefined</button>
    </form>}
    <div role="status" className="feedback" data-tone={state.visible && !state.recall ? "warning" : "info"}>
      <strong>{state.visible ? state.recall ? `Recall · ${state.recall.join("/")}` : "Recall · Undefined" : "Recall hidden"}</strong>
      {state.feedback && <p>{state.feedback}</p>}
    </div>
  </>;
}

function Sections({ block, state, send, busy }: RendererProps) {
  if (!("sections" in block.payload) || !state) return null;
  return <>
    <ol className="steps notch-type-lesson">{block.payload.sections.slice(0, state.shown).map((text, index) => <li key={index}>{text}</li>)}</ol>
    {state.feedback && <p role="status">{state.feedback}</p>}
    {state.shown < block.payload.sections.length && <button disabled={busy} onClick={() => send({ type: "advance" })}>Reveal next step</button>}
  </>;
}

function VisualExplanation({ block }: RendererProps) {
  if (block.kind !== "visual_explanation") return null;
  const { labels: nodes, edges, alternative } = block.payload;
  return <figure>
    <ul className="diagram" aria-label="Relationships">
      {edges.map(([from, to], index) => <li key={index}><span>{nodes[from]}</span><span aria-hidden="true">→</span><span>{nodes[to]}</span></li>)}
    </ul>
    <figcaption>{alternative}</figcaption>
  </figure>;
}

const outcomes = {
  correct_independent: "Correct independent attempt", incorrect_independent: "Incorrect independent attempt",
  assisted: "Assisted attempt", unavailable: "Unavailable checkpoint", completed: "Completed checkpoint",
};

function Checkpoint({ checkpoint, outcome, busy }: RendererProps) {
  return <>
    <p className="instruction">Synthetic checkpoint handoff. Person 1 owns practice and academic evidence.</p>
    <div className="actions">{Object.entries(outcomes).map(([key, label]) => (
      <button key={key} disabled={busy} onClick={() => checkpoint(key)}>{label}</button>
    ))}</div>
    <p className="feedback" data-tone={outcome === "correct_independent" || outcome === "completed" ? "success"
      : outcome === "incorrect_independent" ? "error" : outcome ? "warning" : "info"}
      role="status">{outcome ? `Mock outcome · ${outcomes[outcome as keyof typeof outcomes]}` : "No mock outcome selected."}</p>
  </>;
}

const renderers: Record<Block["kind"], ComponentType<RendererProps>> = {
  explanation: Sections, visual_explanation: VisualExplanation, worked_example: Sections,
  guided_exercise: Sections, simulation: RecallSimulation, practice_checkpoint: Checkpoint,
};

export function rendererFor(kind: string, version: number): ComponentType<RendererProps> | undefined {
  return version === 1 && Object.hasOwn(renderers, kind) ? renderers[kind as Block["kind"]] : undefined;
}

export function renderActivity(props: RendererProps) {
  const Renderer = rendererFor(props.block.kind, props.block.version);
  return Renderer ? createElement(Renderer, { ...props, key: `${props.block.id}:${props.mode}` }) : null;
}
