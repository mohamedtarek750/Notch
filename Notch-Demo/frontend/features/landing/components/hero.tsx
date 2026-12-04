"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, ArrowUpRight, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { LandingCopy } from "../copy";
import type { Lang } from "../data";
import { LOGO_PARTS, LOGO_VIEWBOX } from "../logo-paths";
import { useAppearance, useInView, useReducedMotion } from "../motion";
import narrationData from "../narration.json";
import { Spark } from "./brand";
import { MacBook } from "./macbook";

/** A screen recording of the demo portals, one per appearance. */
const DEMO = {
  dark: { webm: "/landing/hero-dark.webm", mp4: "/landing/hero-dark.mp4", poster: "/landing/hero-dark-poster.jpg" },
  light: { webm: "/landing/hero-light.webm", mp4: "/landing/hero-light.mp4", poster: "/landing/hero-light-poster.jpg" },
} as const;

/** Narration per language; `cues` are the start times (s) of each sentence, `sync` when "Notch" is first spoken. */
const NARRATION = narrationData as Record<Lang, { src: string | null; cues: number[]; sync?: number | null }>;
/** The moment (ms into the intro) the logo's spark lands; the spoken "Notch" is aligned to it. */
const SPARK_AT = 3100;

const SEEN_KEY = "notch-intro-seen";

/** The intro, in ms from its start. */
const TIMELINE = { welcome: 1700, narrate: 2300, demo: 5800, fly: 7800, flyMs: 1700, skipMs: 1100 };
const FLY_EASE = "cubic-bezier(0.7, 0, 0.2, 1)";

/** pending: before the page decides · enter → welcome → demo → fly → done: the intro · idle: no intro. */
type Phase = "pending" | "enter" | "welcome" | "demo" | "fly" | "done" | "idle";
type Sound = "none" | "blocked" | "on" | "muted";
const HOLD: Phase[] = ["enter", "welcome", "demo"];
const SHOWS_DEMO: Phase[] = ["demo", "fly", "done", "idle"];

/** The transform that puts the laptop, large, in the middle of the viewport. */
function centerTransform(anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const narrow = vw < 720;
  const scale = Math.min((narrow ? vw * 0.94 : Math.min(vw * 0.7, 1240)) / box.width, (vh * (narrow ? 0.5 : 0.72)) / box.height);
  const x = vw / 2 - (box.left + box.width / 2);
  const y = vh * 0.46 - (box.top + box.height / 2);
  return `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
}

function WelcomeScreen({ text }: { text: string }) {
  return (
    <div className="nl-welcome" aria-hidden="true">
      <span className="nl-welcome__aurora" />
      <p className="nl-welcome__kicker">{text}</p>
      <div className="nl-welcome__mark">
        <span className="nl-welcome__glow" />
        <svg className="nl-welcome__logo" viewBox={LOGO_VIEWBOX} focusable="false">
          {LOGO_PARTS.map((part, index) => (
            <path key={part.id} className={`nl-logo__${part.id}`} data-tone={part.tone} d={part.d} fillRule="evenodd" style={{ "--i": index } as CSSProperties} />
          ))}
        </svg>
      </div>
    </div>
  );
}

export function Hero({ copy, lang, startRoute }: { copy: LandingCopy; lang: Lang; startRoute: string }) {
  const h = copy.hero;
  const [appearance] = useAppearance();
  const reduced = useReducedMotion();
  const demo = DEMO[appearance];
  const track = NARRATION[lang];

  const [phase, setPhase] = useState<Phase>("pending");
  const [flyMs, setFlyMs] = useState(TIMELINE.flyMs);
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const [sound, setSound] = useState<Sound>("none");
  const [deviceRef, deviceInView] = useInView<HTMLDivElement>({ threshold: 0.08, once: false });
  const anchorRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const timers = useRef<number[]>([]);
  const soundTimer = useRef(0);
  const narrationStart = useRef<number | null>(null);
  const resumeAt = useRef(0);

  const intro = HOLD.includes(phase) || phase === "fly";
  const playing = playChoice ?? !reduced;
  const shouldPlay = SHOWS_DEMO.includes(phase) && playing && deviceInView;

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current.length = 0;
  };
  const after = (ms: number, run: () => void) => { timers.current.push(window.setTimeout(run, ms)); };

  // ---------- Narration ----------
  const startNarration = () => {
    narrationStart.current = performance.now();
    const audio = audioRef.current;
    if (!audio || !track.src) return;
    audio.currentTime = 0;
    audio.muted = false;
    audio.play().then(() => setSound("on")).catch(() => setSound("blocked"));
    // Offer sound only while the narration would still be running.
    window.clearTimeout(soundTimer.current);
    soundTimer.current = window.setTimeout(() => setSound((current) => (current === "blocked" ? "none" : current)), ((track.cues.at(-1) ?? 0) + 4) * 1000);
  };

  /** The browser blocked sound: start from the sentence the visuals have reached. */
  const enableSound = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const elapsed = narrationStart.current === null ? Infinity : (performance.now() - narrationStart.current) / 1000;
    const end = (track.cues.at(-1) ?? 0) + 2;
    const from = elapsed < end ? [...track.cues].reverse().find((cue) => cue <= elapsed) ?? 0 : 0;
    if (from === 0) narrationStart.current = performance.now();
    audio.currentTime = from;
    audio.muted = false;
    audio.play().then(() => setSound("on")).catch(() => {});
  };

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setSound(audio.muted ? "muted" : "on");
  };

  // ---------- Intro ----------
  const land = (ms: number) => {
    clearTimers();
    setFlyMs(ms);
    setPhase("fly");
    after(ms + 120, () => setPhase("done"));
  };

  const startIntro = () => {
    clearTimers();
    try { sessionStorage.setItem(SEEN_KEY, "1"); } catch {}
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
    const video = videoRef.current;
    if (video) { video.pause(); video.currentTime = 0; }
    resumeAt.current = 0;
    audioRef.current?.pause();
    setSound("none");
    setFlyMs(TIMELINE.flyMs);
    setPhase("enter");
    after(TIMELINE.welcome, () => setPhase("welcome"));
    const narrateAt = typeof track.sync === "number" ? Math.min(3000, Math.max(1800, SPARK_AT - track.sync * 1000)) : TIMELINE.narrate;
    after(narrateAt, startNarration);
    after(TIMELINE.demo, () => setPhase("demo"));
    after(TIMELINE.fly, () => land(TIMELINE.flyMs));
  };

  const skip = () => { if (HOLD.includes(phase)) land(TIMELINE.skipMs); };

  // Decide once, on the first frame: the intro plays once per session, from the top of the page.
  const decide = useEffectEvent(() => {
    let seen = false;
    try { seen = sessionStorage.getItem(SEEN_KEY) === "1"; } catch {}
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!seen && !calm && window.scrollY < 80 && !window.location.hash) startIntro();
    else setPhase("idle");
  });
  useEffect(() => {
    const pending = timers.current;
    const frame = requestAnimationFrame(() => decide());
    return () => {
      cancelAnimationFrame(frame);
      pending.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(soundTimer.current);
    };
  }, []);

  // Hold the laptop in the middle of the screen, then let it travel to its place in the hero.
  useLayoutEffect(() => {
    const fly = flyRef.current;
    const anchor = anchorRef.current;
    if (!fly || !anchor) return;
    if (HOLD.includes(phase)) {
      const place = () => { fly.style.transition = "none"; fly.style.transform = centerTransform(anchor); };
      place();
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    }
    if (phase === "fly") {
      fly.style.transition = `transform ${flyMs}ms ${FLY_EASE}`;
      fly.style.transform = "translate3d(0, 0, 0) scale(1)";
      return;
    }
    fly.style.transition = "";
    fly.style.transform = "";
  }, [phase, flyMs]);

  // Scrolling, a key or a click outside the laptop ends the intro: it never holds the page.
  const onIntrusion = useEffectEvent(() => skip());
  useEffect(() => {
    if (!HOLD.includes(phase)) return;
    const onWheel = (event: Event) => { event.preventDefault(); onIntrusion(); };
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest?.(".nl-intro")) return;
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      if ([" ", "ArrowDown", "PageDown", "End"].includes(event.key)) event.preventDefault();
      onIntrusion();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchmove", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchmove", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [phase]);

  // The demo plays while it is on screen, unless the visitor paused it.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (shouldPlay) video.play().catch(() => {});
    else video.pause();
  }, [shouldPlay, appearance]);

  const soundControl = sound === "blocked" ? (
    <button type="button" className="nl-sound" onClick={enableSound}>
      <span className="nl-sound__icon" aria-hidden="true"><Volume2 size={13} /></span>{h.withSound}
    </button>
  ) : sound === "on" || sound === "muted" ? (
    <button type="button" className="nl-ctl" onClick={toggleMute} aria-label={sound === "on" ? h.mute : h.unmute} aria-pressed={sound === "muted"}>
      {sound === "on" ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
    </button>
  ) : null;

  const titleWords = h.titleA.split(" ");

  return (
    <section
      className="nl-hero"
      id="product"
      aria-labelledby="hero-title"
      data-phase={phase}
      data-stage={phase === "pending" || HOLD.includes(phase) ? "hold" : "live"}
      style={{ "--fly": `${flyMs}ms` } as CSSProperties}
    >
      <noscript dangerouslySetInnerHTML={{ __html: "<style>.nl-hero .nl-mac-fly{opacity:1!important}.nl-hero [class]{animation-play-state:running!important}.nl-hero .nl-mac__page,.nl-hero .nl-mac__menubar,.nl-hero .nl-mac__toolbar{opacity:1!important}</style>" }} />
      <div className="nl-hero__backdrop" aria-hidden="true" />

      <div className="nl-hero__grid">
        <div className="nl-hero__intro">
          <p className="nl-pill nl-rise" style={{ "--d": "0ms" } as CSSProperties}><Spark className="nl-pill__spark" />{h.eyebrow}</p>
          <h1 id="hero-title" className="nl-hero__title">
            {titleWords.map((word, index) => <span className="nl-word" key={`${word}-${index}`}><span style={{ "--d": `${80 + index * 70}ms` } as CSSProperties}>{word}</span></span>)}
            {" "}
            <span className="nl-word nl-hero__accent"><span style={{ "--d": `${80 + titleWords.length * 70}ms` } as CSSProperties}>{h.titleB}<Spark className="nl-hero__spark" /></span></span>
          </h1>
          <p className="nl-hero__body nl-rise" style={{ "--d": "380ms" } as CSSProperties}>{h.body}</p>
          <div className="nl-hero__ctas nl-rise" style={{ "--d": "460ms" } as CSSProperties}>
            <a className="nl-btn nl-btn--primary nl-btn--lg" href={startRoute}>{h.primary}<ArrowUpRight className="nl-btn__icon" size={18} aria-hidden="true" /></a>
            <a className="nl-btn nl-btn--ghost nl-btn--lg" href="#how">{h.secondary}<ArrowRight className="nl-btn__icon nl-flip" size={18} aria-hidden="true" /></a>
          </div>
          <p className="nl-hero__note nl-rise" style={{ "--d": "540ms" } as CSSProperties}>{h.note}</p>
        </div>

        <div className="nl-hero__device" ref={deviceRef}>
          <div className="nl-hero__anchor" ref={anchorRef}>
            <div className="nl-mac-fly" ref={flyRef} dir="ltr">
              <MacBook
                title={h.browserTitle}
                overlay={<WelcomeScreen text={h.welcome} />}
                screen={
                  <video
                    key={appearance}
                    ref={videoRef}
                    className="nl-mac__video"
                    muted
                    loop
                    playsInline
                    preload="auto"
                    poster={demo.poster}
                    disablePictureInPicture
                    tabIndex={-1}
                    aria-label={h.device}
                    onLoadedMetadata={(event) => { if (resumeAt.current) event.currentTarget.currentTime = resumeAt.current; }}
                    onTimeUpdate={(event) => { resumeAt.current = event.currentTarget.currentTime; }}
                  >
                    <source src={demo.webm} type='video/webm; codecs="vp9"' />
                    <source src={demo.mp4} type="video/mp4" />
                  </video>
                }
              />
            </div>
          </div>
          <div className="nl-hero__controls">
            <p className="nl-hero__sample">{h.sample}</p>
            <div className="nl-hero__buttons">
              {!intro && soundControl}
              {!reduced && (
                <button type="button" className="nl-ctl" onClick={startIntro} aria-label={h.replay} title={h.replay}>
                  <RotateCcw size={15} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="nl-ctl" onClick={() => setPlayChoice(!playing)} aria-label={playing ? h.pause : h.play} title={playing ? h.pause : h.play}>
                {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {intro && (
        <div className="nl-intro" onClick={skip}>
          <div className="nl-intro__bar" onClick={(event) => event.stopPropagation()}>
            {soundControl}
            <button type="button" className="nl-intro__skip" onClick={skip}>{h.skip}<ArrowRight size={16} className="nl-flip" aria-hidden="true" /></button>
          </div>
        </div>
      )}

      {track.src && (
        <audio
          ref={audioRef}
          src={track.src}
          preload="auto"
          onEnded={() => setSound("none")}
          onEmptied={() => setSound("none")}
        />
      )}
    </section>
  );
}
