"use client";

import { useRef } from "react";
import type { LandingCopy } from "../copy";
import { ordinal, type Lang } from "../data";
import { useScrollProgress } from "../motion";

export function Statement({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const textRef = useRef<HTMLParagraphElement>(null);
  useScrollProgress(textRef, "--p", 0.9, 0.45);
  const words = copy.statement.words.split(" ");
  return (
    <section className="nl-statement" aria-label={copy.statement.shifts[0][0]}>
      <div className="nl-shell">
        <p className="nl-statement__text" ref={textRef} style={{ "--n": words.length } as React.CSSProperties}>
          {words.map((word, index) => <span key={`${word}-${index}`} style={{ "--i": index } as React.CSSProperties}>{word} </span>)}
        </p>
        <ol className="nl-shifts">
          {copy.statement.shifts.map(([title, body], index) => (
            <li key={index} data-reveal style={{ "--d": `${index * 90}ms` } as React.CSSProperties}>
              <span className="nl-shifts__num">{ordinal(index + 1, lang)}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
