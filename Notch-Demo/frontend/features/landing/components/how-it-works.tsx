"use client";

import { useRef } from "react";
import { Check, FileText, Network, Route, TrendingUp } from "lucide-react";
import type { LandingCopy } from "../copy";
import { conceptName, ordinal, type Lang } from "../data";
import { useScrollProgress } from "../motion";

const ICONS = [FileText, Check, Network, TrendingUp];

export function HowItWorks({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const listRef = useRef<HTMLDivElement>(null);
  useScrollProgress(listRef, "--p", 0.7, 0.55);
  const h = copy.how;
  return (
    <section className="nl-section nl-how" id="how" aria-labelledby="how-title">
      <div className="nl-shell nl-how__grid">
        <header className="nl-how__head">
          <p className="nl-eyebrow" data-reveal>{h.eyebrow}</p>
          <h2 id="how-title" className="nl-h2" data-reveal>{h.title}</h2>
        </header>
        <div className="nl-how__steps" ref={listRef}>
          <span className="nl-how__line" aria-hidden="true"><i /></span>
          <ol>
          {h.steps.map(([title, body, chip], index) => {
            const Icon = ICONS[index];
            return (
              <li key={index} className="nl-how__step" data-reveal>
                <span className="nl-how__marker" aria-hidden="true"><Icon size={16} /></span>
                <span className="nl-how__num">{ordinal(index + 1, lang)}</span>
                <h3>{title}</h3>
                <p>{body}</p>
                <StepVisual index={index} chip={chip} lang={lang} />
              </li>
            );
          })}
          </ol>
        </div>
      </div>
    </section>
  );
}

function StepVisual({ index, chip, lang }: { index: number; chip: string; lang: Lang }) {
  if (index === 0) {
    return (
      <div className="nl-how__visual nl-how__visual--extract" aria-hidden="true">
        <span className="nl-file"><FileText size={14} />{chip}</span>
        <span className="nl-how__arrow" />
        <span className="nl-chips">{["PY-FUNC", "PY-STACK", "PY-REC"].map((id, i) => <span key={id} className="nl-chip" style={{ "--d": `${300 + i * 120}ms` } as React.CSSProperties}>{conceptName(id, lang)}</span>)}</span>
      </div>
    );
  }
  if (index === 1) {
    return (
      <div className="nl-how__visual nl-how__visual--approve" aria-hidden="true">
        {["PY-FUNC", "PY-STACK", "PY-REC"].map((id, i) => <span key={id} className="nl-approve" style={{ "--d": `${250 + i * 140}ms` } as React.CSSProperties}><i><Check size={11} /></i>{conceptName(id, lang)}</span>)}
        <small>{chip}</small>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className="nl-how__visual nl-how__visual--path" aria-hidden="true">
        <small>{chip}</small>
        <span className="nl-mini-path">{["PY-FUNC", "PY-STACK", "PY-REC"].map((id, i) => <span key={id} className={i === 1 ? "is-now" : i === 0 ? "is-done" : ""}><i />{conceptName(id, lang)}</span>)}</span>
        <Route size={14} className="nl-how__route" />
      </div>
    );
  }
  return (
    <div className="nl-how__visual nl-how__visual--signal" aria-hidden="true">
      <small>{chip}</small>
      <span className="nl-meter nl-meter--grow"><i /><b style={{ insetInlineStart: "70%" }} /></span>
    </div>
  );
}
