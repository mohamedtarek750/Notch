import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { labels } from "./renderers";

type Row = { id: string; kind: keyof typeof labels; style: string | null; score: number | null };
type Estimate = { positive: number; negative: number; effectiveness: number | null; reliability: number | null; policy_version: string };
type View = {
  token: string; fixtureOnly: true; profiles: string[]; profile: number;
  scenario: string; scenarios: Record<string, string>; saved: string | null; day: number; nextOfferDay: number;
  suggestion: { proposed_presentation: string } | null; before: Row[]; after: Row[];
  plan: (keyof typeof labels)[]; resolved: Record<string, string>;
  estimates: Record<string, Record<string, Estimate>>;
  exposures: { id: string; style: string; revision: string; objective: string; position: number }[];
  associations: { outcome: string; correct: boolean | null; evidence: string; family: string; objective: string; status: string; exposures: string[] }[];
  engagement: unknown[]; feedback: unknown[];
};

const styleLabels: Record<string, string> = { short: "Concise", detailed: "Detailed", steps: "Step by step", example: "Examples" };
const displayStyle = (style: string | null) => style ? styleLabels[style] : "Unknown";
const score = (value: number | null) => value === null ? "Unknown" : value.toFixed(2);
const words = (value: string) => value.replaceAll("_", " ");

function Ranking({ title, rows }: { title: string; rows: Row[] }) {
  return <section className="panel"><h2>{title}</h2><ol aria-label={title}>{rows.map((row) =>
    <li key={row.id}>{labels[row.kind]} · {score(row.score)}</li>)}</ol></section>;
}

function EffectivenessLab() {
  const [data, setData] = useState<View>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [dark, setDark] = useState(false);

  async function request(body: object) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/effectiveness-state", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: data?.token, ...body }),
      });
      const view = await response.json();
      if (!response.ok || !view.fixtureOnly) throw new Error(view.error || "The fixture could not be loaded.");
      setData(view);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The fixture could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const task = setTimeout(() => { void request({ operation: "start", profile: 5, scenario: "profile" }); }, 0);
    return () => clearTimeout(task);
    // Load a fresh synthetic trial on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="workspace-shell" data-notch-theme={dark ? "dark" : "light"}>
    <header className="workspace-header effectiveness-header">
      <strong>Notch <span>/</span> Effectiveness Lab</strong>
      <span className="synthetic">Development only · Synthetic observations</span>
      <button aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? "Light mode" : "Midnight mode"}</button>
    </header>
    <main className="workspace-main">
      <p className="workspace-kicker">CET351 · Calculate recall</p>
      <h1 className="notch-type-h1">Presentation effectiveness</h1>
      <p>Inspect how eligible academic outcomes affect future presentation recommendations.</p>
      {error && <p role="alert" className="workspace-alert">{error}</p>}
      {!data && !error && <p role="status">Loading synthetic observations…</p>}
      {data && <>
        <section className="panel effectiveness-controls" aria-label="Fixture controls">
          <label>Synthetic profile<select value={data.profile} disabled={busy} onChange={(event) =>
            void request({ operation: "start", profile: Number(event.target.value), scenario: data.scenario })
          }>{data.profiles.map((name, id) => <option key={name} value={id}>{name}</option>)}</select></label>
          <label>Evidence scenario<select value={data.scenario} disabled={busy} onChange={(event) =>
            void request({ operation: "start", profile: data.profile, scenario: event.target.value })
          }>{Object.entries(data.scenarios).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        </section>
        <div className="effectiveness-grid">
          <Ranking title="Before effectiveness evidence" rows={data.before} />
          <Ranking title="With eligible effectiveness evidence" rows={data.after} />
        </div>
        <p><strong>Future plan:</strong> {data.plan.map((kind) => labels[kind]).join(" → ")}</p>
        <section className="panel suggestion" aria-labelledby="preference-title">
          <h2 id="preference-title">Presentation preference</h2>
          <p role="status">Saved fixture preference: <strong>{displayStyle(data.saved)}</strong></p>
          {data.suggestion ? <>
            <p>Your eligible practice was more often correct after this format in the fixture. Would you like to save <strong>{displayStyle(data.suggestion.proposed_presentation)}</strong> as your preference?</p>
            <div className="actions decision-actions">{(["Accept", "Reject", "Defer"] as const).map((decision) =>
              <button className={decision === "Accept" ? "primary" : undefined} key={decision} disabled={busy}
                onClick={() => void request({ operation: "decision", decision: decision.toLowerCase() })}>{decision}</button>)}</div>
          </> : <p role="status">No preference suggestion available.</p>}
          <p className="muted">Fixture day {data.day} · Next eligible offer day {data.nextOfferDay}</p>
          <button disabled={busy} onClick={() => void request({ operation: "advance" })}>Advance fixture day</button>
        </section>
        <section className="panel effectiveness-scroll" aria-labelledby="estimate-title">
          <h2 id="estimate-title">Academic estimates</h2>
          <p>Observational associations. Engagement and feedback are listed separately.</p>
          <table className="effectiveness-table" aria-label="Academic estimates">
            <thead><tr><th scope="col">Scope</th><th scope="col">Presentation</th><th scope="col">Correct / incorrect</th><th scope="col">Estimate</th><th scope="col">Reliability</th></tr></thead>
            <tbody>{Object.entries(data.estimates).flatMap(([scope, estimates]) => Object.entries(estimates).map(([style, item]) =>
              <tr key={`${scope}:${style}`}><td>{words(scope)}</td><td>{displayStyle(style)}</td>
                <td>{item.positive} / {item.negative}</td><td>{score(item.effectiveness)}</td><td>{score(item.reliability)}</td></tr>))}</tbody>
          </table>
          <p>Selected scope: {Object.entries(data.resolved).map(([style, level]) => `${displayStyle(style)} · ${level}`).join(", ") || "Unknown"}</p>
        </section>
        <details className="panel fixture-controls diagnostics">
          <summary>Evidence diagnostics</summary>
          <h2>Exposure history</h2>
          <ul>{data.exposures.map((row) => <li key={row.id}>{row.id} · {displayStyle(row.style)} · {row.revision} · {row.objective} · position {row.position}</li>)}</ul>
          <h2>Outcomes and attribution</h2>
          <ul>{data.associations.map((row) => <li key={row.outcome}>{row.outcome} · {row.correct === null ? "unknown" : row.correct ? "correct" : "incorrect"}
            {" · "}{row.family} · {row.objective} · {words(row.evidence)} · <strong>{words(row.status)}</strong>
            {row.exposures.length ? ` · ${row.exposures.join(", ")}` : ""}</li>)}</ul>
          <p>Engagement observations: {data.engagement.length} · Explicit feedback: {data.feedback.length}</p>
        </details>
      </>}
      <p><a href="/workspace">Return to the development workspace</a></p>
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(<EffectivenessLab />);
