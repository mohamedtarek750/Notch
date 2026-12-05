"use client";

import { useEffect, useState } from "react";
import { ArrowUp, BookOpen, ChevronLeft, FileWarning, Quote, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import type { LandingCopy } from "../copy";
import { band, conceptName, pct, student, tutorScripts, type Lang } from "../data";
import { useInView, useReducedMotion } from "../motion";
import { Spark } from "./brand";

type Phase = "idle" | "asking" | "typing" | "streaming" | "done";
const nour = student("S-NOUR");

export function Tutor({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const t = copy.tutor;
  const reduced = useReducedMotion();
  const [phoneRef, inView] = useInView<HTMLDivElement>({ threshold: 0.35 });
  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [shown, setShown] = useState(0);
  const [run, setRun] = useState(0);
  const script = tutorScripts[active];
  const words = script.answer.split(" ");

  // Start the first conversation once the phone is on screen.
  useEffect(() => {
    if (inView && phase === "idle") {
      const id = window.setTimeout(() => setPhase("asking"), 0);
      return () => window.clearTimeout(id);
    }
  }, [inView, phase]);

  useEffect(() => {
    if (phase === "idle" || phase === "done") return;
    if (reduced) {
      const id = window.setTimeout(() => { setShown(words.length); setPhase("done"); }, 0);
      return () => window.clearTimeout(id);
    }
    if (phase === "asking") {
      const id = window.setTimeout(() => setPhase("typing"), 450);
      return () => window.clearTimeout(id);
    }
    if (phase === "typing") {
      const id = window.setTimeout(() => setPhase("streaming"), 1100);
      return () => window.clearTimeout(id);
    }
    if (shown >= words.length) {
      const id = window.setTimeout(() => setPhase("done"), 120);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => setShown((count) => Math.min(words.length, count + 2)), 55);
    return () => window.clearTimeout(id);
  }, [phase, shown, words.length, reduced, run]);

  const ask = (index: number) => {
    setActive(index);
    setShown(0);
    setPhase("asking");
    setRun((value) => value + 1);
  };

  const related = script.related;
  const relatedValue = nour.mastery[related] ?? 0;
  const answerDir = script.lang === "ar" ? "rtl" : "ltr";

  return (
    <section className="nl-section nl-tutor" id="tutor" aria-labelledby="tutor-title">
      <div className="nl-shell nl-tutor__grid">
        <div className="nl-tutor__copy">
          <p className="nl-eyebrow" data-reveal>{t.eyebrow}</p>
          <h2 id="tutor-title" className="nl-h2" data-reveal>{t.title}</h2>
          <p className="nl-lead" data-reveal>{t.body}</p>

          <div className="nl-tutor__prompts" data-reveal>
            <p className="nl-label">{t.try}</p>
            <div role="group" aria-label={t.try}>
              {tutorScripts.map((item, index) => (
                <button key={item.question} type="button" className="nl-prompt" aria-pressed={active === index && phase !== "idle"} onClick={() => ask(index)} lang={item.lang} dir={item.lang === "ar" ? "rtl" : "ltr"}>
                  {item.source ? <Sparkles size={14} aria-hidden="true" /> : <FileWarning size={14} aria-hidden="true" />}
                  {item.question}
                </button>
              ))}
            </div>
          </div>

          <ul className="nl-points" data-reveal>
            {t.points.map(([title, body]) => <li key={title}><ShieldCheck size={16} aria-hidden="true" /><div><strong>{title}</strong><span>{body}</span></div></li>)}
          </ul>
        </div>

        <div className="nl-tutor__device" ref={phoneRef} data-reveal>
          <div className="nl-tutor__orb" aria-hidden="true" />
          <div className="nl-phone">
            <div className="nl-phone__screen">
              <div className="nl-phone__island" aria-hidden="true" />
              <div className="nl-phone__status" aria-hidden="true"><span>9:41</span><span className="nl-phone__icons"><i /><i /><i /></span></div>
              <header className="nl-chat__head">
                <ChevronLeft size={18} className="nl-flip" aria-hidden="true" />
                <span className="nl-chat__logo"><Spark /></span>
                <div><strong>{t.header}</strong><small>{t.course}</small></div>
              </header>

              <div className="nl-chat__log" aria-live="polite" key={run}>
                {phase !== "idle" && (
                  <div className="nl-msg nl-msg--me" lang={script.lang} dir={answerDir}>{script.question}</div>
                )}
                {phase === "typing" && (
                  <div className="nl-msg nl-msg--ai nl-msg--typing" aria-label={t.typing}><span /><span /><span /></div>
                )}
                {(phase === "streaming" || phase === "done") && (
                  <div className={`nl-msg nl-msg--ai ${script.source ? "" : "is-gap"}`}>
                    <p lang={script.lang} dir={answerDir}>
                      {words.slice(0, shown).map((word, index) => <span key={index} className="nl-token">{word} </span>)}
                      {phase === "streaming" && <i className="nl-caret" aria-hidden="true" />}
                    </p>
                    {phase === "done" && (
                      <div className="nl-msg__meta">
                        {script.source ? (
                          <span className="nl-cite"><Quote size={12} aria-hidden="true" /><span><b>{t.source}</b>{script.source[lang]}</span></span>
                        ) : (
                          <span className="nl-cite is-gap"><FileWarning size={12} aria-hidden="true" /><span><b>{t.noSource}</b></span></span>
                        )}
                        <span className="nl-related">
                          <span><small>{t.related}</small><strong>{conceptName(related, lang)} · {pct(relatedValue, lang)}</strong></span>
                          <span className={`nl-badge nl-tone-${band(relatedValue).tone}`}><BookOpen size={11} aria-hidden="true" />{t.practice}</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="nl-chat__composer">
                <span>{t.composer}</span>
                <button type="button" onClick={() => ask(active)} aria-label={t.replay}>{phase === "done" ? <RotateCcw size={14} aria-hidden="true" /> : <ArrowUp size={15} aria-hidden="true" />}</button>
              </div>
              <div className="nl-phone__home" aria-hidden="true" />
            </div>
          </div>
          <p className="nl-sample nl-tutor__disclosure"><ShieldCheck size={13} aria-hidden="true" />{t.disclosure}</p>
        </div>
      </div>
    </section>
  );
}
