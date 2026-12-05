"use client";
/* eslint-disable react-hooks/refs -- The shared renderer registry creates its element from a versioned activity contract. */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { renderActivity, type Block, type ActivityState, type Mode, type Action } from "@/dev/activity-lab/renderers";
import { fixtureQuestion, evaluateFixtureAnswer } from "./fixture-checks";
import styles from "./student-learning-workspace.module.css";

type View = {
  token: string; version: number; revision: number; fixtureOnly: true; status: string; notice: string;
  block: Block | null; activity: ActivityState | null; mode: Mode; choice: string; choiceScope?: string;
  availableChoices: string[]; journeyPhase: number; journeyProgress: number;
  journey: { objective: string; stage: string; completed: boolean }[];
  sequence: { id: string; kind: string; completed: boolean }[]; review: boolean;
  remediation: boolean; canStartRemediation: boolean; canReturn: boolean; checkpointOutcome: string | null;
};
const titles = ["Actual positives", "Predicted positives", "Precision", "Recall"];
const formats: Record<string, string> = { automatic: "Automatic", simple: "Simpler explanation", detailed: "More detail", steps: "Step by step", visual: "Visual explanation", example: "Worked example", interactive: "Interactive exploration" };
const apiBase = process.env.NEXT_PUBLIC_NOTCH_ACTIVITY_LAB_URL ?? "http://127.0.0.1:3070";
const storageKey = "notch.person2.portal-fixture.v1";

export function StudentLearningWorkspace() {
  const [view, setView] = useState<View>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<"roadmap" | "learning" | "support">("learning");
  const [tab, setTab] = useState<"chat" | "content">("chat");
  const [settings, setSettings] = useState(false);
  const [scope, setScope] = useState<"explanation" | "session">("explanation");
  const [dark, setDark] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const [hint, setHint] = useState(false);
  const [assistanceUsed, setAssistanceUsed] = useState(false);
  const [messages, setMessages] = useState<{ from: string; text: string }[]>([]);
  const [draft, setDraft] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const lock = useRef(false);

  async function request(body: Record<string, unknown>, current?: View) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const prior = current ?? view;
      const response = await fetch(`${apiBase}/workspace-state`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: prior?.token, version: prior?.version, revision: prior?.revision, ...body }) });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || "This learning step could not load.");
      if (!next.fixtureOnly) throw new Error("The fixture returned unexpected academic data.");
      localStorage.setItem(storageKey, JSON.stringify({ token: next.token, version: next.version }));
      setView(next); setAnswer(null); setHint(false);
      if (!(body.operation === "checkpoint" && next.block?.id === prior?.block?.id && next.checkpointOutcome === "incorrect_independent")) setAssistanceUsed(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "This learning step could not load."); }
    finally { setBusy(false); lock.current = false; }
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      setDark(document.documentElement.dataset.notchTheme !== "light");
      const profile = new URLSearchParams(location.search).get("fixtureProfile");
      if (profile && /^[0-5]$/.test(profile)) { void request({ operation: "start", profile: Number(profile), journey: true }); return; }
      try { const saved = localStorage.getItem(storageKey); if (saved) { void request({ operation: "resume", ...JSON.parse(saved) }); return; } } catch { /* start clean fixture */ }
      void request({ operation: "start", profile: 0, journey: true });
    }, 0);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const phase = view?.journeyPhase ?? 0;
  const intermediate = phase === 3 && view?.block?.kind === "practice_checkpoint" && !view?.sequence.some(item => item.completed);
  const question = fixtureQuestion(phase, intermediate);
  const current = view?.remediation ? titles[0] : phase < 4 ? titles[phase] : "Concept check";
  const outcome = view?.checkpointOutcome;
  const isCheck = view?.block?.kind === "practice_checkpoint";
  const isCorrect = outcome === "correct_independent" || outcome === "completed";
  const sendActivity = (action: Action) => { void request({ operation: "activity", action }); };
  const suggest = (text: string, reply: string) => setMessages(items => [...items, { from: "You", text }, { from: "Study guide · scripted fixture", text: reply }]);
  function toggleTheme() { const theme = dark ? "light" : "dark"; document.documentElement.dataset.notchTheme = theme; localStorage.setItem("notch-appearance", theme); setDark(!dark); }

  return <section className={styles.shell} aria-label="Personalized learning development preview">
    <div className={styles.topline}><Link href="/student/courses">← My Courses</Link><span>CET351 / Classification outcomes</span><button onClick={toggleTheme}>{dark ? "Light theme" : "Midnight theme"}</button></div>
    <div className={styles.disclosure}>Synthetic learning preview · No published materials or academic records are changed.</div>
    <div className={styles.mobileNav} aria-label="Learning panels">{(["roadmap", "learning", "support"] as const).map(name => <button key={name} aria-current={panel === name ? "page" : undefined} onClick={() => setPanel(name)}>{name === "support" ? "Chat / Content" : name[0].toUpperCase() + name.slice(1)}</button>)}</div>
    <div className={styles.columns} data-panel={panel}>
      <nav className={styles.roadmap} aria-label="Lecture roadmap">
        <small>LECTURE · SYNTHETIC</small><h2>Classification outcomes</h2>
        <progress aria-label="Lecture progress" max={view?.journey?.length || 1} value={view?.journeyProgress || 0} />
        <p className={styles.progress}>{view?.journeyProgress || 0} steps complete</p>
        <details open><summary>Confusion matrix</summary><ol>{titles.slice(0,2).map((title,i)=><li key={title} aria-current={phase === i ? "step" : undefined}>{phase > i ? "✓" : phase === i ? "●" : "○"} {title}</li>)}</ol></details>
        <details open><summary>Detection metrics</summary><ol>{titles.slice(2).map((title,i)=><li key={title} aria-current={phase === i+2 ? "step" : undefined}>{phase > i+2 ? "✓" : phase === i+2 ? "●" : "○"} {title}</li>)}</ol></details>
        <p className={styles.progress}>Required checks · {view?.journey?.filter(x => x.stage === "subconcept_checkpoint" && x.completed).length || 0} / 4</p>
        <p className={styles.progress}>Whole-concept check · {phase >= 4 ? "Current" : "After sub-concepts"}</p>
        {view?.canStartRemediation && <p className={styles.warning}>Review the prerequisite: actual positives.</p>}
      </nav>
      <div className={styles.learning}>
        <div className={styles.learningBar}><span>Learning / {current}</span><button aria-expanded={settings} onClick={() => setSettings(!settings)}>Personalize</button></div>
        {settings && <div className={styles.popover}><h2>Personalize</h2><p>Automatic presentation is on by default.</p><label>Presentation<select value={view?.availableChoices?.includes(view.choice) ? view.choice : "automatic"} disabled={busy} onChange={event => { void request({operation:"presentation",choice:event.target.value,scope}); }}>{Object.entries(formats).filter(([id])=>view?.availableChoices?.includes(id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Apply to<select value={scope} onChange={event=>setScope(event.target.value as typeof scope)}><option value="explanation">Current explanation</option><option value="session">Current session</option></select></label><button disabled={busy || view?.choice === "automatic"} onClick={()=>void request({operation:"presentation",choice:"automatic",scope})}>Return to automatic</button><button onClick={()=>setSettings(false)}>Close</button></div>}
        <div className={styles.lesson}>
          <p className={styles.eyebrow}>CET351 · Sample lecture · {phase < 4 ? `Part ${phase+1} of 4` : "Final check"}</p>
          <h1>{current}</h1><p className={styles.lead}>{phase === 0 ? "Start with what really belongs to the positive class." : phase === 1 ? "Now compare the model's positive predictions." : phase === 2 ? "How often is a positive prediction correct?" : phase === 3 ? "How many actual positives did the model find?" : "Put the four outcomes together."}</p>
          <div className={styles.matrix}><strong>Confusion matrix</strong><div className={styles.matrixGrid}><span /> <span>Predicted +</span><span>Predicted −</span><span>Actual +</span><b>6 detected<br /><small>TP</small></b><b>4 missed<br /><small>FN</small></b><span>Actual −</span><b>2 false alarms<br /><small>FP</small></b><b>8 correctly rejected<br /><small>TN</small></b></div></div>
          {phase >= 2 && <div className={styles.formula}><strong>{phase === 2 ? "Precision = TP / (TP + FP) = 6 / 8 = 75%" : "Recall = TP / (TP + FN) = 6 / 10 = 60%"}</strong><span>Use the highlighted count as the numerator; the denominator depends on the question.</span></div>}
          {error && <p role="alert" className={styles.warning}>{error}</p>}
          {view?.notice && <p role="status" className={styles.notice}>{view.notice}</p>}
          {!view && !error && <p role="status">Loading this learning step…</p>}
          {isCheck && <form className={styles.check} onSubmit={event=>{event.preventDefault(); if(answer !== null) void request({operation:"checkpoint",outcome:evaluateFixtureAnswer(answer,question.answer,assistanceUsed)});}}><h2>Check your understanding</h2><p>{question.prompt}</p>{question.choices.map((choice,i)=><label key={choice}><input type="radio" name="answer" checked={answer===i} onChange={()=>setAnswer(i)} disabled={busy || Boolean(outcome && isCorrect)} />{choice}</label>)}<div className={styles.actions}><button type="button" onClick={()=>{if(!hint)setAssistanceUsed(true);setHint(!hint);}}>{hint ? "Hide hint" : "Show hint"}</button><button className={styles.primary} disabled={busy || answer===null} type="submit">Check answer</button></div>{hint && <p>{question.hint}</p>}{outcome && <p role="status">{isCorrect ? "Correct. Continue when ready." : outcome === "assisted" ? "Correct with a hint. This is practice feedback, not independent evidence." : "Try again using the hint and the matrix."}</p>}</form>}
          {view?.block && !isCheck && <section className={styles.activity} aria-label="Learning activity">{renderActivity({block:view.block,mode:view.mode,state:view.activity,busy:busy || view.review,send:sendActivity,checkpoint:()=>undefined,outcome:""})}{view.activity && <div className={styles.actions}>{view.review ? <button onClick={()=>void request({operation:"resume"})}>Return to current step</button> : !view.activity.completed && <button className={styles.primary} disabled={busy || !view.activity.canComplete} onClick={()=>sendActivity({type:"complete"})}>Continue learning</button>}</div>}</section>}
          {view?.canStartRemediation && <button onClick={()=>void request({operation:"remediation"})}>Review prerequisite</button>}
          {view?.canReturn && <button onClick={()=>void request({operation:"return"})}>Return to recall</button>}
          <div className={styles.bottomNav}><button disabled={!view?.review && phase===0} onClick={()=>{ const completed=view?.sequence.find(x=>x.completed); if(completed) void request({operation:"review",review:completed.id}); }}>← Previous</button><span>{current}</span><button disabled={busy || !view?.activity?.completed} onClick={()=>void request({operation:"continue"})}>Continue →</button></div>
        </div>
      </div>
      <aside className={styles.support} aria-label="Learning support"><div className={styles.tabs} role="tablist"><button role="tab" aria-selected={tab==="chat"} onClick={()=>setTab("chat")}>Chat</button><button role="tab" aria-selected={tab==="content"} onClick={()=>setTab("content")}>Content</button></div>{tab==="chat" ? <div className={styles.chat}><div className={styles.chatHistory} role="log" aria-label="Conversation"><p className={styles.chatIntro}>Study guide · scripted fixture<br /><span>Ask about {current?.toLowerCase()} or choose a suggestion.</span></p>{messages.map((m,i)=><p key={i}><strong>{m.from}</strong><br />{m.text}</p>)}</div><div className={styles.chatBottom}><p className={styles.disclaimer}>Scripted fixture responses; no AI request is sent.</p><div className={styles.suggestions}><button onClick={()=>suggest("Explain with an example", "In this sample, six actual positives were detected and four were missed.")}>Explain with an example</button><button onClick={()=>suggest("Help with the formula", "Precision uses predicted positives; recall uses actual positives.")}>Help with the formula</button></div><form onSubmit={event=>{event.preventDefault();if(draft.trim()){suggest(draft.trim(),"This fixture supports the suggestions above. A connected tutor is not active here.");setDraft("");}}}><label htmlFor="student-fixture-chat">Ask about this concept</label><div><textarea id="student-fixture-chat" value={draft} onChange={event=>setDraft(event.target.value)} placeholder="Ask about this concept…" /><button aria-label="Send message">➤</button></div></form></div></div> : <div className={styles.content}><p>Synthetic four-page lecture document</p><div className={styles.documentPage}><Image unoptimized width={707} height={1000} src={`/fixtures/classification-page-${page}.png`} alt={`Synthetic classification lecture document, page ${page} of 4`} style={{width:`${zoom}%`,height:"auto"}} /></div><div className={styles.docControls}><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>{page} / 4</span><button disabled={page===4} onClick={()=>setPage(page+1)}>Next</button><button disabled={zoom<=75} onClick={()=>setZoom(zoom-25)}>−</button><span>{zoom}%</span><button disabled={zoom>=150} onClick={()=>setZoom(zoom+25)}>+</button><a href={`/student/personalized-learning/fixture.pdf#page=${page}&zoom=${zoom}`} target="_blank" rel="noopener noreferrer">Open PDF</a></div></div>}</aside>
    </div>
  </section>;
}
