"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Flag, MousePointerClick, Target } from "lucide-react";
import type { LandingCopy } from "../copy";
import { band, bandNames, conceptName, curve, dependents, fmt, mapLayout, pathBetween, pct, personas, prerequisites, PREREQUISITE_READY, PY_CONCEPTS, student, type Lang } from "../data";

const W = 200;
const H = 104;
const point = (id: string): [number, number] => [(mapLayout[id].x / 100) * W, (mapLayout[id].y / 100) * H];
const studentNameAr: Record<string, string> = { "S-NOUR": "نور", "S-AHMED": "أحمد", "S-MARIAM": "مريم" };

export function KnowledgeMap({ copy, lang }: { copy: LandingCopy; lang: Lang }) {
  const m = copy.map;
  const [personaId, setPersonaId] = useState<string>(personas[0].id);
  const persona = personas.find((item) => item.id === personaId) ?? personas[0];
  const record = student(persona.id);
  const path = pathBetween(persona.focus, persona.target);
  const [selectedId, setSelectedId] = useState<string>(persona.focus);
  const selected = PY_CONCEPTS.some((concept) => concept.id === selectedId) ? selectedId : persona.focus;
  const value = record.mastery[selected] ?? 0;
  const info = band(value);
  const name = (id: string) => (lang === "ar" ? studentNameAr[id] : student(id).name);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // On narrow screens the map scrolls sideways: bring the student's starting concept into view.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 4) return;
    const node = scroller.querySelector<HTMLElement>(".nl-node.is-focus");
    if (!node) return;
    const a = node.getBoundingClientRect();
    const b = scroller.getBoundingClientRect();
    scroller.scrollBy({ left: a.left + a.width / 2 - (b.left + b.width / 2), behavior: "smooth" });
  }, [persona.id, lang]);

  const choose = (id: string) => {
    const next = personas.find((item) => item.id === id) ?? personas[0];
    setPersonaId(next.id);
    setSelectedId(next.focus);
  };

  const pathEdge = (from: string, to: string) => {
    const a = path.indexOf(from);
    return a >= 0 && path[a + 1] === to;
  };

  return (
    <section className="nl-section nl-map" id="map" aria-labelledby="map-title">
      <div className="nl-shell">
        <header className="nl-head nl-head--split" data-reveal>
          <div>
            <p className="nl-eyebrow">{m.eyebrow}</p>
            <h2 id="map-title" className="nl-h2">{m.title}</h2>
          </div>
          <p className="nl-lead">{m.body}</p>
        </header>

        <div className="nl-map__app" data-reveal>
          <div className="nl-map__personas" role="radiogroup" aria-label={m.pickLabel}>
            {personas.map((item) => {
              const checked = item.id === persona.id;
              return (
                <button key={item.id} type="button" role="radio" aria-checked={checked} className="nl-persona" onClick={() => choose(item.id)}>
                  <span className="nl-avatar" aria-hidden="true">{name(item.id).slice(0, 1)}</span>
                  <span className="nl-persona__text">
                    <strong>{name(item.id)}</strong>
                    <small>{m.goal} {conceptName(item.target, lang)}</small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="nl-map__body">
            <div className="nl-map__scroller" ref={scrollerRef} tabIndex={0} aria-label={m.scrollHint}>
              <div className="nl-map__canvas" role="group" aria-label={m.canvasLabel} key={persona.id}>
                <svg className="nl-map__edges" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
                  {PY_CONCEPTS.flatMap((concept) => concept.prerequisites.map((from) => {
                    const onPath = pathEdge(from, concept.id);
                    const linked = from === selected || concept.id === selected;
                    return <g key={`${from}-${concept.id}`} className={`nl-edge ${onPath ? "is-path" : linked ? "is-linked" : ""}`}>
                      <path d={curve(point(from), point(concept.id))} className="nl-edge__base" />
                      <path d={curve(point(from), point(concept.id))} className="nl-edge__glow" pathLength={1} />
                    </g>;
                  }))}
                </svg>
                {PY_CONCEPTS.map((concept, index) => {
                  const mastery = record.mastery[concept.id] ?? 0;
                  const tone = band(mastery).tone;
                  const step = path.indexOf(concept.id);
                  const isSel = concept.id === selected;
                  return (
                    <button
                      key={concept.id}
                      type="button"
                      className={`nl-node nl-tone-${tone} ${step >= 0 ? "is-path" : ""} ${isSel ? "is-selected" : ""} ${concept.id === persona.focus ? "is-focus" : ""} ${concept.id === persona.target ? "is-target" : ""}`}
                      style={{ left: `${mapLayout[concept.id].x}%`, top: `${mapLayout[concept.id].y}%`, "--d": `${index * 40}ms` } as React.CSSProperties}
                      aria-pressed={isSel}
                      aria-label={`${conceptName(concept.id, lang)}, ${pct(mastery, lang)}, ${band(mastery).name[lang]}${step >= 0 ? `, ${m.inPath}` : ""}`}
                      onClick={() => setSelectedId(concept.id)}
                    >
                      {step >= 0 && <span className="nl-node__step" aria-hidden="true">{concept.id === persona.target ? <Flag size={10} /> : fmt(step + 1, lang)}</span>}
                      <span className="nl-node__name">{conceptName(concept.id, lang)}</span>
                      <span className="nl-node__bar" aria-hidden="true"><i style={{ width: `${mastery}%` }} /></span>
                      <span className="nl-node__value">{pct(mastery, lang)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <aside className="nl-map__panel" aria-live="polite">
              <p className="nl-map__panel-kicker">
                {selected === persona.focus ? <><Target size={14} aria-hidden="true" />{m.startHere}</> : path.includes(selected) ? <><ArrowRight size={14} className="nl-flip" aria-hidden="true" />{m.inPath}</> : <><MousePointerClick size={14} aria-hidden="true" />{m.hint}</>}
              </p>
              <h3 key={`${persona.id}-${selected}`} className="nl-map__panel-title">{conceptName(selected, lang)}</h3>
              <div className="nl-map__score">
                <strong>{pct(value, lang)}</strong>
                <span className={`nl-badge nl-tone-${info.tone}`}>{info.name[lang]}</span>
              </div>
              <div className="nl-meter nl-meter--lg" aria-hidden="true">
                <i style={{ width: `${value}%` }} />
                <b style={{ insetInlineStart: `${PREREQUISITE_READY}%` }} />
              </div>
              <p className="nl-map__ready">{m.ready} {pct(PREREQUISITE_READY, lang)}</p>

              <dl className="nl-map__rel">
                <div>
                  <dt>{m.builds}</dt>
                  <dd>{prerequisites(selected).length ? prerequisites(selected).map((id) => <button type="button" key={id} className={`nl-tag nl-tone-${band(record.mastery[id] ?? 0).tone}`} onClick={() => setSelectedId(id)}><i />{conceptName(id, lang)}</button>) : <span className="nl-muted">{m.none}</span>}</dd>
                </div>
                <div>
                  <dt>{m.supports}</dt>
                  <dd>{dependents(selected).length ? dependents(selected).map((id) => <button type="button" key={id} className={`nl-tag nl-tone-${band(record.mastery[id] ?? 0).tone}`} onClick={() => setSelectedId(id)}><i />{conceptName(id, lang)}</button>) : <span className="nl-muted">{m.nothing}</span>}</dd>
                </div>
              </dl>

              <div className="nl-map__route">
                <p>{m.path} · {name(persona.id)}</p>
                <ol>
                  {path.map((id, index) => (
                    <li key={id} className={id === selected ? "is-current" : ""}>
                      <button type="button" onClick={() => setSelectedId(id)}><span>{index === path.length - 1 ? <Flag size={10} aria-hidden="true" /> : fmt(index + 1, lang)}</span>{conceptName(id, lang)}</button>
                    </li>
                  ))}
                </ol>
              </div>
            </aside>
          </div>

          <div className="nl-map__foot">
            <ul className="nl-legend" aria-label={m.legend}>
              {(["danger", "warning", "progress", "success"] as const).map((tone, index) => <li key={tone} className={`nl-tone-${tone}`}><i />{Object.values(bandNames)[index][lang]}</li>)}
            </ul>
            <p className="nl-sample">{m.sample}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
