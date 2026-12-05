import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MiddlePanel, choices, type ExperienceView, type PanelEvent } from "./middle-panel";
import { rendererFor, type Block } from "./renderers";

type Workspace = ExperienceView & {
  token: string; version: number; fixtureOnly: true; profiles: string[]; profile: number;
  scenario: string; checkpointOutcome: string | null; remediation: boolean;
  canStartRemediation: boolean; canReturn: boolean; savedPreference: string | null;
  journeyPhase?: number; journeyProgress?: number;
  journey?: { objective: string; id: string; stage: string; required: boolean; completed: boolean }[];
  availableChoices?: string[]; choiceScope?: "explanation" | "session";
};
const STORAGE = "notch.person2.workspace.fixture";
const Checkpoint = rendererFor("practice_checkpoint", 1)!;

export function WorkspaceApp({ integrated = false, apiBase = "", storageKey = STORAGE }: {
  integrated?: boolean;
  apiBase?: string;
  storageKey?: string;
}) {
  const [view, setView] = useState<Workspace>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [dark, setDark] = useState(false);
  const [hint, setHint] = useState(false);
  const [supportTab, setSupportTab] = useState<"chat" | "content">("chat");
  const [mobilePanel, setMobilePanel] = useState<"learning" | "roadmap" | "support">("learning");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presentationScope, setPresentationScope] = useState<"explanation" | "session">("explanation");
  const [draft, setDraft] = useState("");
  const [conversation, setConversation] = useState<string[]>([]);
  const [documentPage, setDocumentPage] = useState(1);
  const [documentZoom, setDocumentZoom] = useState(100);
  const lock = useRef(false);

  async function request(body: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${apiBase}/workspace-state`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: view?.token, version: view?.version, revision: view?.revision, ...body }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || "The learning experience could not load.");
      if (!next.fixtureOnly) throw new Error("This prototype only accepts synthetic experiences.");
      localStorage.setItem(storageKey, JSON.stringify({ token: next.token, version: next.version }));
      setView(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The learning experience could not load.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  useEffect(() => {
    const task = setTimeout(() => {
      const previewProfile = integrated ? new URLSearchParams(window.location.search).get("fixtureProfile") : null;
      if (previewProfile !== null && /^[0-5]$/.test(previewProfile)) {
        void request({ operation: "start", profile: Number(previewProfile), journey: true });
        return;
      }
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) { void request({ ...JSON.parse(saved), operation: "resume" }); return; }
      } catch {
        setError("The saved experience is invalid. Start a new fixture.");
        setBusy(false);
        return;
      }
      void request({ operation: "start", profile: 0, journey: integrated });
    }, 0);
    return () => clearTimeout(task);
    // A reload restores this browser's development handle once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = (event: PanelEvent) => { void request(event); };
  const titles = ["Identify actual positives", "Identify predicted positives", "Calculate precision", "Calculate recall"];
  const concept = view?.remediation ? "Identify actual positives"
    : view?.journeyPhase !== undefined && view.journeyPhase < titles.length ? titles[view.journeyPhase] : "Classification outcomes check";
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setDark(document.documentElement.dataset.notchTheme !== "light");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function toggleTheme() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.notchTheme = theme;
    localStorage.setItem("notch-appearance", theme);
    setDark(theme === "dark");
  }

  return <div className={integrated ? "workspace-shell integrated-workspace" : "workspace-shell"} data-mobile-panel={mobilePanel} data-notch-theme={dark ? "dark" : "light"}>
    {!integrated && <header className="workspace-header"><strong>Notch <span>/</span> Learning</strong>
      <span className="synthetic">Development prototype · Synthetic data</span>
      <button aria-pressed={dark} onClick={toggleTheme}>{dark ? "Light mode" : "Midnight mode"}</button>
    </header>}
    <div className="workspace-main">
      {/* This component also bundles as a standalone Activity Lab application. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      {integrated && <><div className="integrated-toolbar"><a href="/student/courses">← Courses</a><span>CET351 / Sample lecture / Classification outcomes</span><span className="synthetic">Synthetic preview</span>{error && <button onClick={() => { void request({ operation: "start", profile: 0, journey: true }); }}>Restart sample</button>}<button aria-pressed={dark} onClick={toggleTheme}>{dark ? "Light" : "Midnight"}</button></div>
        <nav className="mobile-workspace-nav" aria-label="Learning panels"><button aria-current={mobilePanel === "learning" ? "page" : undefined} onClick={() => setMobilePanel("learning")}>Learning</button><button aria-current={mobilePanel === "roadmap" ? "page" : undefined} onClick={() => setMobilePanel("roadmap")}>Roadmap</button><button aria-current={mobilePanel === "support" ? "page" : undefined} onClick={() => setMobilePanel("support")}>Chat / Content</button></nav></>}
      <div className="workspace-grid">
        <nav className="panel roadmap" data-panel="roadmap" aria-label="Lecture roadmap · synthetic fixture">
          <p className="workspace-kicker">CET351 · Sample lecture</p><h2>Classification outcomes</h2>
          <progress aria-label="Lecture progress" max={view?.journey?.length || view?.sequence.length || 1} value={view?.journeyProgress ?? view?.sequence.filter(item => item.completed).length ?? 0} />
          <details open><summary>Confusion matrix</summary><ol>{titles.slice(0, 2).map((title, index) => <li key={title} aria-current={view?.journeyPhase === index ? "location" : undefined}>{title} · {view?.journeyPhase !== undefined && view.journeyPhase > index ? "Complete" : view?.journeyPhase === index ? "Current" : "Upcoming"}</li>)}</ol></details>
          <details open><summary>Detection metrics</summary><ol>{titles.slice(2).map((title, offset) => <li key={title} aria-current={view?.journeyPhase === offset + 2 ? "location" : undefined}>{title} · {view?.journeyPhase !== undefined && view.journeyPhase > offset + 2 ? "Complete" : view?.journeyPhase === offset + 2 ? "Current" : "Upcoming"}</li>)}</ol></details>
          <p className="roadmap-progress">Required sub-concept checks · {view?.journey?.filter(item => item.stage === "subconcept_checkpoint" && item.completed).length ?? 0} / 4</p>
          <p className="roadmap-progress">Whole-concept check · {view?.journeyPhase === 5 ? "Complete" : view?.journeyPhase === 4 ? "Current" : "After sub-concepts"}</p>
          <p className="roadmap-progress">Current position · {concept}</p>
          {view?.canStartRemediation && <p className="instruction" data-tone="warning">Review the actual-positive concept before continuing.</p>}
        </nav>
        <div data-panel="learning" className="learning-column">{integrated && <div className="learning-tools"><span>Learning / {concept}</span><button aria-expanded={settingsOpen} aria-controls="presentation-settings" onClick={() => setSettingsOpen(!settingsOpen)}>Personalize</button>{settingsOpen && <div id="presentation-settings" className="settings-popover"><h2>Learning presentation</h2><p>Automatic personalization is the default.</p><label>Format<select value={view?.availableChoices?.includes(view.choice) ? view.choice : "automatic"} disabled={busy || view?.journeyPhase === 4 || view?.journeyPhase === 5} onChange={event => { void request({ operation: "presentation", choice: event.target.value, scope: presentationScope }); }}>{Object.entries(choices).filter(([id]) => view?.availableChoices?.includes(id)).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label><label>Apply to<select value={presentationScope} onChange={event => { const scope = event.target.value as "explanation" | "session"; setPresentationScope(scope); if (view?.choice && view.choice !== "automatic") void request({ operation: "presentation", choice: view.choice, scope }); }}><option value="explanation">Current explanation</option><option value="session">Current session</option></select></label><p className="support-note">Saved global preferences stay unchanged. Unavailable formats are omitted.</p><button disabled={busy || view?.choice === "automatic"} onClick={() => { void request({ operation: "presentation", choice: "automatic", scope: presentationScope }); }}>Return to automatic</button><button onClick={() => setSettingsOpen(false)}>Close</button></div>}</div>}
        <MiddlePanel courseLabel={integrated ? "CET351 · Synthetic lecture" : undefined} concept={concept} objectiveLabel={view?.remediation
          || view?.journeyPhase === 0 ? "Distinguish actual positives from predicted positives."
          : view?.journeyPhase === 1 ? "Identify the cases labelled positive by the model."
          : view?.journeyPhase === 2 ? "Find the fraction of predicted positives that are correct."
          : view?.journeyPhase === 3 ? "Find the fraction of actual positives correctly detected."
          : "Bring together the confusion matrix, precision and recall."} view={view} busy={busy} error={error}
          onEvent={send} checkpoint={view?.block && <Checkpoint block={view.block as Block}
            state={null} mode="guided" busy={busy || view.review} send={() => undefined}
            checkpoint={(outcome) => { void request({ operation: "checkpoint", outcome }); }} outcome={view.checkpointOutcome ?? ""} />} /></div>
        <aside className="panel workspace-support" data-panel="support" aria-labelledby="support-title">
          <p className="workspace-kicker">Learning support · Synthetic preview</p><h2 id="support-title">Study support</h2>
          <div role="tablist" aria-label="Learning support" onKeyDown={event => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              const next = supportTab === "chat" ? "content" : "chat";
              setSupportTab(next);
              event.currentTarget.querySelector<HTMLButtonElement>(`[data-support-tab="${next}"]`)?.focus();
            }
          }}>
            <button id="support-tab-chat" data-support-tab="chat" role="tab" aria-controls="support-panel" aria-selected={supportTab === "chat"} tabIndex={supportTab === "chat" ? 0 : -1} onClick={() => setSupportTab("chat")}>Chat</button>
            <button id="support-tab-content" data-support-tab="content" role="tab" aria-controls="support-panel" aria-selected={supportTab === "content"} tabIndex={supportTab === "content" ? 0 : -1} onClick={() => setSupportTab("content")}>Content</button>
          </div>
          {supportTab === "chat" ? <section id="support-panel" role="tabpanel" aria-labelledby="support-tab-chat" tabIndex={0}>
            <div className="chat-history" aria-live="polite"><p><strong>Study guide</strong><br />{view?.remediation ? "Start with the actual class before considering any prediction." : "Need help finding the denominator?"}</p>{conversation.map((message, index) => <p key={index}><strong>{index % 2 ? "Study guide" : "You"}</strong><br />{message}</p>)}</div>
            <p className="support-note">Synthetic scripted guidance. No AI request is sent.</p>
            <div className="chat-suggestions"><button onClick={() => { setConversation(items => [...items, "Explain the denominator.", "The denominator counts every actual positive: detected plus missed."]); }}>Explain the denominator</button><button onClick={() => { setConversation(items => [...items, "Show a worked example.", "With six detected and four missed cases, recall is 6 ÷ 10."]); }}>Show a worked example</button></div>
            <form className="chat-composer" onSubmit={event => { event.preventDefault(); if (!draft.trim()) return; setConversation(items => [...items, draft.trim(), "This fixture can offer the two suggested explanations above. A connected tutor is pending."]); setDraft(""); }}><label htmlFor="fixture-chat">Ask about this concept</label><textarea id="fixture-chat" value={draft} onChange={event => setDraft(event.target.value)} /><button type="submit">Send</button></form>
            <button aria-expanded={hint} onClick={() => setHint(!hint)}>{hint ? "Hide hint" : "Show a hint"}</button>
            {hint && <p role="status">{view?.remediation ? "Look at the actual class label." : "Add the detected and missed actual positives."}</p>}
            {view?.canStartRemediation && <button disabled={busy} onClick={() => { void request({ operation: "remediation" }); }}>Open prerequisite review</button>}
            {view?.canReturn && <button disabled={busy} onClick={() => { void request({ operation: "return" }); }}>Mock clearance · Return to recall</button>}
          </section> : <section id="support-panel" role="tabpanel" aria-labelledby="support-tab-content" tabIndex={0}>
            <p className="support-note">Four-page synthetic PDF fixture · No instructor-approved source is connected.</p><strong>Classification outcomes · Sample document</strong>
            <iframe key={`${documentPage}:${documentZoom}`} title="Synthetic classification lecture PDF" className="document-page" src={`/student/personalized-learning/fixture.pdf#page=${documentPage}&zoom=${documentZoom}&toolbar=0`} />
            <div className="document-controls"><button disabled={documentPage === 1} onClick={() => setDocumentPage(page => page - 1)}>Previous page</button><span>{documentPage} / 4</span><button disabled={documentPage === 4} onClick={() => setDocumentPage(page => page + 1)}>Next page</button><button disabled={documentZoom <= 75} onClick={() => setDocumentZoom(documentZoom - 25)}>−</button><span>{documentZoom}%</span><button disabled={documentZoom >= 150} onClick={() => setDocumentZoom(documentZoom + 25)}>+</button><a href={`/student/personalized-learning/fixture.pdf#page=${documentPage}&zoom=${documentZoom}`} target="_blank" rel="noopener noreferrer">Expand document</a></div>
          </section>}
        </aside>
      </div>
      <details className="panel fixture-controls">
        <summary>{integrated ? "Development preview controls" : "Development controls"}</summary>
        {!view && <button disabled={busy} onClick={() => { void request({ operation: "start", profile: 0, journey: integrated }); }}>Start new fixture</button>}
        {view && <>
          <label>Synthetic profile<select value={view.profile} disabled={busy} onChange={(event) => {
            setHint(false);
            void request({ operation: "start", profile: Number(event.target.value), journey: integrated });
          }}>{view.profiles.map((name, id) => <option key={name} value={id}>{name}</option>)}</select></label>
          <p>Saved presentation · {view.savedPreference ?? "unknown"}</p>
          <div className="actions">
            <button disabled={busy} onClick={() => { void request({ operation: "academic" }); }}>Update mock academic context</button>
            <button disabled={busy} onClick={() => { void request({ operation: "difficulty" }); }}>Record mock difficulty</button>
            <button disabled={busy} onClick={() => { void request({ operation: "authorization", scenario: "revoked" }); }}>Revoke source access</button>
            <button disabled={busy} onClick={() => { void request({ operation: "authorization", scenario: "ready", newRelease: true }); }}>Load new release</button>
          </div>
        </>}
        {!integrated && <>
          {/* This standalone workspace runs outside the Next.js router. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <p><a href="/">Open Activity Lab</a></p>
        </>}
      </details>
    </div>
  </div>;
}

const standaloneRoot = typeof document === "undefined" ? null : document.getElementById("root");
if (standaloneRoot) createRoot(standaloneRoot).render(<WorkspaceApp />);
