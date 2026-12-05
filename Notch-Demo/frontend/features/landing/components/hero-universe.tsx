"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import type { LandingLanguage } from "../translations";

const scenes = {
  en: ["Explore a course", "Uncover knowledge gaps", "Build a personal path", "Ask the course tutor", "See your next step"],
  ar: ["استكشف المقرر", "اكتشف الفجوات المعرفية", "ابنِ مسارك الشخصي", "اسأل مساعد المقرر", "اعرف خطوتك التالية"],
};

export function HeroUniverse({ language, startRoute }: { language: LandingLanguage; startRoute: string }) {
  const ar = language === "ar";
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [visible, setVisible] = useState(true);
  const hero = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setReduced(preference.matches);
    syncPreference();
    preference.addEventListener("change", syncPreference);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (hero.current) observer?.observe(hero.current);
    return () => {
      preference.removeEventListener("change", syncPreference);
      observer?.disconnect();
    };
  }, []);

  function moveCamera(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || paused || reduced) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--camera-x", `${((event.clientX - left) / width - .5) * 22}px`);
    event.currentTarget.style.setProperty("--camera-y", `${((event.clientY - top) / height - .5) * 14}px`);
  }

  return (
    <div className="notch-film" ref={hero} data-paused={paused || !visible} onPointerMove={moveCamera}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty("--camera-x");
        event.currentTarget.style.removeProperty("--camera-y");
      }}>
      <div className="notch-film__media" aria-hidden="true">
        <svg className="notch-film__art" viewBox="0 0 900 680" fill="none">
          <defs>
            <linearGradient id="film-surface" x2="1" y2="1">
              <stop stopColor="#3d2879" /><stop offset="1" stopColor="#160e2f" />
            </linearGradient>
            <linearGradient id="film-paper" x2="1" y2="1">
              <stop stopColor="#f1e9ff" /><stop offset="1" stopColor="#a788f6" />
            </linearGradient>
            <radialGradient id="film-halo">
              <stop stopColor="#8b58ff" stopOpacity=".62" /><stop offset="1" stopColor="#8b58ff" stopOpacity="0" />
            </radialGradient>
            <pattern id="film-grid" width="44" height="44" patternUnits="userSpaceOnUse">
              <path d="M44 0H0V44" stroke="#b79bff" strokeOpacity=".25" />
            </pattern>
          </defs>
          <ellipse cx="520" cy="330" rx="380" ry="305" fill="url(#film-halo)" />
          <path d="M82 454L520 251L864 385L452 598Z" fill="url(#film-grid)" opacity=".6" />
          <path d="M63 497L519 286L881 423M101 541L520 347L818 460M170 565L523 406L753 493" stroke="#b79bff" opacity=".21" />

          <g className="notch-film__scene notch-film__scene--course">
            <path d="M164 437L527 262L801 379L449 549Z" fill="#170e30" stroke="#8764d4" strokeWidth="2" />
            <path d="M236 419L525 279L739 371L450 514Z" fill="#2e1d57" stroke="#b79bff" />
            <path d="M336 368L527 271L670 334L481 431Z" fill="#6b48b7" stroke="#b79bff" />
            <path d="M336 355L527 258L670 321L481 418Z" fill="url(#film-paper)" />
            <path d="M366 341L518 267L610 308L460 386Z" fill="#412477" />
            <path d="M425 339L488 316L544 333M488 316L500 285" stroke="#e3d2ff" strokeWidth="4" strokeLinecap="round" />
            <path d="M490 389L618 326M509 394L613 343M524 399L631 346" stroke="#472e88" strokeWidth="3" strokeLinecap="round" />
            <path d="M642 402c-13-14-40-26-62-21l-19 6c-8 3-7 11 2 12l23 1-18 12c-7 6-2 14 7 11l25-15 28 24 29-19z" fill="#d5bdff" />
            <path d="M637 402l98 46-51 28-75-53z" fill="#7150ba" stroke="#c8aaff" strokeWidth="2" />
            <path d="M351 242L502 174L593 213L441 283Z" fill="#241342" stroke="#a287f0" />
            <path d="M385 238L488 190M399 247L472 213M413 256L504 213" stroke="#b79bff" strokeWidth="3" strokeLinecap="round" opacity=".8" />
          </g>

          <g className="notch-film__scene notch-film__scene--gaps">
            <path d="M268 369L437 228L555 377L695 214L772 346M437 228L695 214" stroke="#9370df" strokeWidth="3" />
            <path className="notch-film__trace" d="M268 369L437 228L555 377L695 214" stroke="#f2e9ff" strokeWidth="3" strokeDasharray="14 34" />
            {[[268,369],[437,228],[555,377],[695,214],[772,346]].map(([x,y], index) =>
              <g key={x} transform={`translate(${x} ${y})`}>
                <circle r="49" fill="#8b58ff" opacity=".18" />
                <circle r="32" fill={index === 3 ? "#55314a" : "url(#film-surface)"} stroke={index === 3 ? "#ffc982" : "#cdb5ff"} strokeWidth="3" />
                {index === 3 ? <path d="M0-12V3M0 11v2" stroke="#ffc982" strokeWidth="4" strokeLinecap="round" /> : <path d="M-10 0l7 7 14-15" stroke="#cdb5ff" strokeWidth="4" strokeLinecap="round" />}
              </g>
            )}
          </g>

          <g className="notch-film__scene notch-film__scene--path">
            <path d="M225 412C337 478 354 250 468 313S639 375 731 196" stroke="#4b3084" strokeWidth="35" strokeLinecap="round" />
            <path d="M225 412C337 478 354 250 468 313S639 375 731 196" stroke="#b79bff" strokeWidth="5" strokeLinecap="round" />
            <path className="notch-film__trace" d="M225 412C337 478 354 250 468 313S639 375 731 196" stroke="white" strokeWidth="5" strokeDasharray="22 75" />
            <path d="M468 313C490 248 518 231 586 224" stroke="#9c7ed8" strokeWidth="3" strokeDasharray="7 10" />
            {[[225,412],[468,313],[586,224],[731,196]].map(([x,y], index) =>
              <g key={x}><circle cx={x} cy={y} r={index === 3 ? 47 : 32} fill="#2e1a58" stroke="#b79bff" strokeWidth="2" /><circle cx={x} cy={y} r={index === 3 ? 22 : 12} fill={index === 2 ? "#685391" : "#e8daff"} /></g>
            )}
          </g>

          <g className="notch-film__scene notch-film__scene--tutor">
            <path d="M285 299h325a24 24 0 0 1 24 24v100a24 24 0 0 1-24 24H350l-59 33v-33h-6a24 24 0 0 1-24-24V323a24 24 0 0 1 24-24Z" fill="url(#film-surface)" stroke="#cdb5ff" strokeWidth="2" />
            <path d="M449 172h278a21 21 0 0 1 21 21v60a21 21 0 0 1-21 21v29l-47-29H449a21 21 0 0 1-21-21v-60a21 21 0 0 1 21-21Z" fill="url(#film-paper)" />
            <path d="M472 209h227m-227 23h149" stroke="#62429f" strokeWidth="5" strokeLinecap="round" />
            <path d="M310 345h264m-264 25h204m-204 25h229" stroke="#ccb4ff" strokeWidth="5" strokeLinecap="round" />
            <path d="M576 412L665 452" stroke="#b79bff" strokeWidth="2" strokeDasharray="5 7" />
            <rect x="648" y="432" width="135" height="59" rx="15" fill="#342058" stroke="#b79bff" />
            <path d="M668 448h11l6 6v20h-17zm27 8h66m-66 11h46" stroke="#e8d9ff" strokeWidth="2" strokeLinecap="round" />
          </g>

          <g className="notch-film__scene notch-film__scene--progress">
            <path d="M245 430H780M245 355H780M245 280H780M245 205H780" stroke="#ae8df3" opacity=".35" />
            {[96,148,119,202,252].map((height, index) =>
              <rect key={height} x={273 + index * 99} y={430 - height} width="60" height={height} rx="9" fill={index === 4 ? "url(#film-paper)" : "url(#film-surface)"} stroke="#b79bff" strokeWidth="2" />
            )}
            <path className="notch-film__trace" d="M303 306L402 249L501 266L600 193L699 132L761 91" stroke="#eee3ff" strokeWidth="4" strokeDasharray="14 9" />
            <path d="M734 91h27v27" stroke="#eee3ff" strokeWidth="4" strokeLinecap="round" />
          </g>
        </svg>
        <div className="notch-film__chapters">
          {scenes[language].map((scene, index) => <span key={index} className="notch-film__scene" style={{ "--chapter": index } as React.CSSProperties}>{scene}</span>)}
        </div>
      </div>

      <div className="notch-film__copy">
        <h1 id="hero-title">{ar ? <>تعلّم من <em>زاويتك.</em></> : <>Learn at your <em>angle.</em></>}</h1>
        <p>{ar ? "اكتشف فجواتك المعرفية، واتبع مسار تعلّم مخصصًا، واحصل على دعم بالذكاء الاصطناعي يستند إلى مواد مقررك." : "Discover your knowledge gaps, follow a personalized learning path, and get AI-powered support grounded in your course materials."}</p>
        <div className="notch-film__actions">
          <a className="landing__primary-btn" href={startRoute}>{ar ? "ابدأ رحلتك التعليمية" : "Start your learning journey"}<ArrowUpRight size={17} /></a>
          <a className="notch-film__explore" href="#how-it-works">{ar ? "استكشف Notch" : "Explore Notch"}<ArrowDown size={16} /></a>
        </div>
      </div>

      <div className="notch-film__controls">
        <a href="#how-it-works"><ArrowDown size={16} />{ar ? "مرّر للاستكشاف" : "Scroll to explore"}</a>
        {!reduced && <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? (ar ? "استئناف الحركة" : "Play animation") : (ar ? "إيقاف الحركة مؤقتًا" : "Pause animation")}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>}
      </div>
    </div>
  );
}
