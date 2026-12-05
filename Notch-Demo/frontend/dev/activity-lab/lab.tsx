import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { labels, rendererFor, type Action, type ActivityState, type Block, type Mode } from "./renderers";

type Catalog = { fixtureOnly: true; profiles: string[]; status: string; readiness: string; plan: string[]; ranking: string[]; blocks: Block[] };

async function json<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "The lab request failed.");
  return body;
}

function Lab() {
  const [profile, setProfile] = useState(0);
  const [scenario, setScenario] = useState("ready");
  const [catalog, setCatalog] = useState<Catalog>();
  const [selection, select] = useState("");
  const [mode, setMode] = useState<Mode>("guided");
  const [state, setState] = useState<ActivityState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [snapshotInput, setSnapshotInput] = useState("");
  const [outcome, setOutcome] = useState("");
  const [visited, setVisited] = useState<string[]>([]);
  const requestEpoch = useRef(0);
  const actionRef = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const block = catalog?.blocks.find((item) => item.id === selection);
  const Renderer = block && rendererFor(block.kind, block.version);

  useEffect(() => {
    const epoch = ++requestEpoch.current;
    json<Catalog>(`/fixture?profile=${profile}&scenario=${scenario}`).then((next) => {
      if (requestEpoch.current !== epoch) return;
      if (!next.fixtureOnly) throw new Error("Fixture-only content is required.");
      setCatalog(next);
      select(next.plan[0] ?? "");
    }).catch((failure) => { if (requestEpoch.current === epoch) setError(failure.message); });
  }, [profile, scenario]);

  const endpoint = (extra: object) => json<ActivityState & { outcome?: string }>("/activity", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile, scenario, revision: selection, mode, ...extra }),
  });

  useEffect(() => {
    if (!selection || selection === "lab-checkpoint") return;
    const epoch = ++requestEpoch.current;
    setBusy(true);
    json<ActivityState>("/activity", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile, scenario, revision: selection, mode }),
    }).then((initial) => {
      if (requestEpoch.current === epoch) setState(initial);
    }).catch((failure) => {
      if (requestEpoch.current === epoch) setError(failure.message);
    }).finally(() => { if (requestEpoch.current === epoch) setBusy(false); });
  }, [profile, scenario, selection, mode]);

  function clearActivity() {
    requestEpoch.current++;
    setError("");
    setState(null);
    setOutcome("");
    setBusy(false);
    actionRef.current = false;
  }

  function choose(id: string, nextMode: Mode = "guided") {
    if (id === selection && nextMode === mode) return;
    clearActivity();
    select(id);
    setMode(nextMode);
  }

  function changeCatalog(nextProfile: number, nextScenario: string) {
    clearActivity();
    setVisited([]);
    setCatalog(undefined);
    select("");
    setMode("guided");
    setProfile(nextProfile);
    setScenario(nextScenario);
  }

  async function update(extra: object) {
    if (busy || actionRef.current) return;
    actionRef.current = true;
    const epoch = requestEpoch.current;
    setError("");
    setBusy(true);
    try {
      const next = await endpoint(extra);
      if (requestEpoch.current !== epoch) return;
      if (next.outcome) setOutcome(next.outcome);
      else setState(next);
    } catch (failure) {
      if (requestEpoch.current === epoch) setError((failure as Error).message);
    } finally {
      if (requestEpoch.current === epoch) {
        actionRef.current = false;
        setBusy(false);
      }
    }
  }

  const position = catalog?.plan.indexOf(selection) ?? -1;
  const nextBlock = position >= 0 ? catalog?.plan[position + 1] : undefined;
  return <>
    <header><span className="brand">Notch<span> / </span>Activity Lab</span><span className="fixture">Synthetic fixtures · Development only</span></header>
    <main>
      <section className="intro"><p className="course">CET351 / Model evaluation</p><h1 className="notch-type-h1">Calculate recall</h1>
        <p>Explore how detecting or missing an actual positive changes recall.</p>
      </section>
      <div className="layout">
        <aside className="panel controls">
          <h2>Learning plan</h2>
          <label>Synthetic profile<select value={profile} onChange={(event) => changeCatalog(Number(event.target.value), scenario)}>
            {catalog?.profiles.map((name, index) => <option value={index} key={name}>{name}</option>) ?? <option value={profile}>Loading profiles…</option>}
          </select></label>
          <p className="muted">Readiness · {catalog?.readiness === "diagnostic_first" ? "Synthetic prerequisite gap" : catalog ? "Proceed" : "Checking"}</p>
          <ol className="plan">{catalog?.plan.map((id) => <li key={id}>
            <button aria-current={selection === id ? "step" : undefined} onClick={() => choose(id)}>
              {labels[catalog.blocks.find((item) => item.id === id)!.kind]}{visited.includes(id) ? " · Completed" : ""}
            </button>
          </li>)}</ol>
          <label>Eligible fixture revision<select value={selection} onChange={(event) => choose(event.target.value)}>
            {!selection && <option value="">No revision selected</option>}
            {catalog?.blocks.map((item) => <option key={item.id} value={item.id}>{labels[item.kind]} · {item.version}</option>)}
          </select></label>
          <label>Content scenario<select value={scenario} onChange={(event) => changeCatalog(profile, event.target.value)}>
            <option value="ready">Eligible content</option><option value="invalid">Invalid simulation</option>
            <option value="obsolete">Obsolete simulation</option><option value="revoked">Revoked content</option>
          </select></label>
          {scenario !== "ready" && <p role="status">{scenario === "revoked" ? "Content sources are revoked." : "The simulation failed eligibility and is unavailable."}</p>}
        </aside>
        <section className="panel activity" aria-labelledby="activity-title">
          <div className="activity-heading"><h2 id="activity-title" ref={heading} tabIndex={-1}>{block ? labels[block.kind] : "Activity unavailable"}</h2>
            {block && block.modes.length > 1 && <label>Presentation mode<select value={mode} onChange={(event) => choose(selection, event.target.value as Mode)}>
              {block.modes.map((item) => <option key={item} value={item}>{item}</option>)}
            </select></label>}
          </div>
          {error && <p role="alert">{error}</p>}
          {catalog?.status === "unavailable" && <p>Choose an eligible content scenario to continue.</p>}
          {block && Renderer && <Renderer key={`${selection}:${mode}`} block={block} state={state} mode={mode} busy={busy}
            send={(action: Action) => { void update({ action, snapshot: state?.snapshot }); }}
            checkpoint={(choice) => { void update({ outcome: choice }); }} outcome={outcome} />}
          {block && !Renderer && <p role="status">This template version is unsupported.</p>}
          {state && <div className="actions">
            <button disabled={!state.canComplete || busy} onClick={() => { void update({ action: { type: "complete" }, snapshot: state.snapshot }); }}>Complete activity</button>
            <button disabled={busy} onClick={() => { void update({ action: { type: "reset" }, snapshot: state.snapshot }); }}>Reset</button>
            {state.completed && <span role="status">Activity completed</span>}
            {state.completed && nextBlock && <button onClick={() => {
              setVisited((previous) => [...previous, selection]);
              choose(nextBlock);
              heading.current?.focus();
            }}>Continue</button>}
          </div>}
        </section>
        <aside className="panel inspector">
          <h2>State inspector</h2>
          <p className="muted">Local exploration state and lifecycle events.</p>
          <pre aria-label="Serialized snapshot">{state ? JSON.stringify(state.snapshot, null, 2) : "No activity snapshot"}</pre>
          {state && <p>Last event · <strong>{state.event}</strong></p>}
          <label>Snapshot to restore<textarea value={snapshotInput} onChange={(event) => setSnapshotInput(event.target.value)} rows={4} /></label>
          <button disabled={!state || !snapshotInput || busy} onClick={() => {
            try {
              const restored = JSON.parse(snapshotInput);
              if (!restored || typeof restored !== "object" || Array.isArray(restored)) throw new Error();
              void update({ snapshot: restored });
            } catch { setError("Enter a JSON snapshot object."); }
          }}>Restore snapshot</button>
        </aside>
      </div>
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<Lab />);
