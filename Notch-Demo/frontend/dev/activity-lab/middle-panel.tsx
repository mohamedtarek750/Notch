import type { ReactNode } from "react";
import { labels, renderActivity, type Action, type ActivityState, type Block, type Mode } from "./renderers";

export const choices = {
  automatic: "Automatic", simple: "Simpler explanation", detailed: "More detail", steps: "Step by step",
  visual: "Visual explanation", example: "Worked example", interactive: "Interactive exploration",
};
export type Choice = keyof typeof choices;
export type SequenceBlock = { id: string; kind: Block["kind"]; version: number; completed: boolean };
export type ExperienceView = {
  status: "ready" | "complete" | "unavailable" | "incomplete";
  objective: string; release: string; revision: number;
  sequence: SequenceBlock[]; active: string | null; block: Block | null;
  activity: ActivityState | null; mode: Mode; choice: Choice; review: boolean; pending: boolean; notice: string;
};
export type PanelEvent =
  | { operation: "activity"; action: Action }
  | { operation: "mode"; mode: Mode }
  | { operation: "presentation"; choice: Choice }
  | { operation: "review"; review: string }
  | { operation: "continue" | "resume" | "regenerate" };

export function MiddlePanel({ courseLabel = "Machine learning foundations", concept, objectiveLabel, view, busy, error, onEvent, checkpoint }: {
  courseLabel?: string; concept: string; objectiveLabel: string; view?: ExperienceView; busy: boolean; error: string;
  onEvent: (event: PanelEvent) => void; checkpoint?: ReactNode;
}) {
  const block = view?.block;
  const completed = view?.sequence.filter((item) => item.completed).length ?? 0;
  return <article className="panel learning" aria-labelledby="concept-title">
    <p className="workspace-kicker">{courseLabel}</p>
    <h1 id="concept-title" className="notch-type-h1">{concept}</h1>
    <p className="notch-type-lesson">{objectiveLabel}</p>
    {error && <p className="workspace-alert" role="alert">{error}</p>}
    {!view && !error && <p className="instruction" role="status">Loading your learning experience…</p>}
    {view && <>
      <div className="progress-label"><span>Learning progress</span><strong>{completed} of {view.sequence.length} complete</strong></div>
      <progress aria-label="Learning progress" max={view.sequence.length || 1} value={completed} />
      <ol className="sequence" aria-label="Learning sequence">{view.sequence.map((item) => <li key={item.id}
        aria-current={item.id === view.active ? "step" : undefined}>
        {item.completed ? <button disabled={busy} onClick={() => onEvent({ operation: "review", review: item.id })}>
          <span aria-hidden="true">✓ </span>Review {labels[item.kind].toLowerCase()}
        </button> : <span>{labels[item.kind]}</span>}
      </li>)}</ol>
      {view.status === "unavailable" ? <p className="instruction" data-tone="warning" role="status">This content is currently unavailable.</p> : <>
        {!view.review && block && block.kind !== "practice_checkpoint" && <div className="presentation">
          <label>Presentation<select value={view.choice} disabled={busy} onChange={(event) => onEvent({
            operation: "presentation", choice: event.target.value as Choice,
          })}>{Object.entries(choices).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          {block.kind === "explanation" && <button disabled={busy || view.pending} onClick={() => onEvent({ operation: "regenerate" })}>Request another explanation</button>}
          {block.modes.length > 1 && <label>Activity mode<select value={view.mode} disabled={busy} onChange={(event) => onEvent({
            operation: "mode", mode: event.target.value as Mode,
          })}>{block.modes.map((mode) => <option key={mode}>{mode}</option>)}</select></label>}
        </div>}
        {view.notice && <p className="instruction" data-tone={view.pending ? "warning" : "info"} role="status">{view.notice}</p>}
        {view.status === "incomplete" && <p className="instruction" data-tone="warning" role="status">A required part of this experience is unavailable.</p>}
        {view.status === "complete" && !view.review && <h2 role="status">Learning sequence complete</h2>}
        {block && <section className="block" aria-labelledby="block-title">
          <h2 id="block-title" className="notch-type-h5">{view.review ? "Review · " : ""}{labels[block.kind]}</h2>
          {block.kind === "practice_checkpoint" ? checkpoint : renderActivity({
            block, mode: view.mode, state: view.activity, busy: busy || view.review,
            send: (action) => onEvent({ operation: "activity", action }), checkpoint: () => undefined, outcome: "",
          }) ?? <p role="status">This activity version is unavailable.</p>}
          {view.activity && !view.review && <div className="actions">
            {view.activity.completed
              ? <button className="primary" disabled={busy} onClick={() => onEvent({ operation: "continue" })}>Continue</button>
              : <button className="primary" disabled={busy || !view.activity.canComplete} onClick={() => onEvent({
                operation: "activity", action: { type: "complete" },
              })}>Continue learning</button>}
            {block.kind !== "explanation" && <button disabled={busy} onClick={() => onEvent({ operation: "activity", action: { type: "reset" } })}>Try this activity again</button>}
          </div>}
        </section>}
        {view.review && <button disabled={busy} onClick={() => onEvent({ operation: "resume" })}>Return to current step</button>}
      </>}
    </>}
  </article>;
}
