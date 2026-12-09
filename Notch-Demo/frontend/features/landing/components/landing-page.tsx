"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, Languages, Menu, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { landingCopy } from "../copy";
import { ordinal, type Lang } from "../data";
import { useAppearance, useRevealAll } from "../motion";
import { Spark, Wordmark } from "./brand";
import { Hero } from "./hero";
import { HowItWorks } from "./how-it-works";
import { KnowledgeMap } from "./knowledge-map";
import { Roles } from "./roles";
import { Statement } from "./statement";
import { Tutor } from "./tutor";
import "../landing.css";

const SECTIONS = ["map", "tutor", "roles", "how"] as const;

export function LandingPage({ startRoute }: { startRoute: string }) {
  const [lang, setLang] = useState<Lang>("en");
  const [appearance, setAppearance] = useAppearance();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState<string>("");
  const rootRef = useRef<HTMLElement>(null);
  const copy = landingCopy[lang];
  const rtl = lang === "ar";
  useRevealAll(rootRef);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
      const line = window.innerHeight * 0.4;
      let current = "";
      for (const id of SECTIONS) {
        const node = document.getElementById(id);
        if (node && node.getBoundingClientRect().top <= line) current = id;
      }
      const footer = document.querySelector(".nl-principles");
      if (footer && footer.getBoundingClientRect().top <= line) current = "";
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const links: [string, string][] = [["map", copy.nav.map], ["tutor", copy.nav.tutor], ["roles", copy.nav.roles], ["how", copy.nav.how]];

  return (
    <main className="nl" ref={rootRef} dir={rtl ? "rtl" : "ltr"} lang={lang}>
      <a className="nl-skip" href="#content">{copy.skip}</a>

      <header className={`nl-nav ${scrolled ? "is-scrolled" : ""} ${menuOpen ? "is-open" : ""}`}>
        <div className="nl-nav__inner">
          <a href="#top" className="nl-nav__logo" onClick={() => setMenuOpen(false)}><Wordmark width={96} priority /></a>
          <nav id="nl-menu" className="nl-nav__links" aria-label={copy.navLabel}>
            {links.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={active === id ? "location" : undefined} onClick={() => setMenuOpen(false)}>{label}</a>)}
            <div className="nl-nav__mobile-ctas">
              <a className="nl-btn nl-btn--ghost" href="/login">{copy.signIn}</a>
              <a className="nl-btn nl-btn--primary" href={startRoute}>{copy.start}<ArrowUpRight size={16} aria-hidden="true" /></a>
            </div>
          </nav>
          <div className="nl-nav__actions">
            <button type="button" className="nl-icon-btn nl-icon-btn--text" onClick={() => setLang(rtl ? "en" : "ar")} aria-label={copy.langSwitch} lang={rtl ? "en" : "ar"}><Languages size={16} aria-hidden="true" /><span>{copy.langLabel}</span></button>
            <button type="button" className="nl-icon-btn" title={appearance === "dark" ? copy.toLight : copy.toDark} onClick={() => setAppearance(appearance === "dark" ? "light" : "dark")} aria-label={appearance === "dark" ? copy.toLight : copy.toDark}>
              <Sun size={17} className="nl-theme-icon nl-theme-icon--sun" aria-hidden="true" />
              <Moon size={17} className="nl-theme-icon nl-theme-icon--moon" aria-hidden="true" />
            </button>
            <a className="nl-nav__signin" href="/login">{copy.signIn}</a>
            <a className="nl-btn nl-btn--primary nl-btn--sm nl-nav__cta" href={startRoute}>{copy.start}<ArrowUpRight className="nl-btn__icon" size={15} aria-hidden="true" /></a>
            <button type="button" className="nl-icon-btn nl-nav__toggle" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen} aria-controls="nl-menu" aria-label={menuOpen ? copy.menuClose : copy.menuOpen}>{menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}</button>
          </div>
        </div>
      </header>

      <div id="content">
        <div id="top" />
        <Hero copy={copy} lang={lang} startRoute={startRoute} />
        <Statement copy={copy} lang={lang} />
        <KnowledgeMap copy={copy} lang={lang} />
        <Tutor copy={copy} lang={lang} />
        <Roles copy={copy} lang={lang} />
        <HowItWorks copy={copy} lang={lang} />

        <section className="nl-principles" aria-labelledby="principles-title">
          <div className="nl-shell">
            <header className="nl-head" data-reveal>
              <p className="nl-eyebrow">{copy.principles.eyebrow}</p>
              <h2 id="principles-title" className="nl-h2">{copy.principles.title}</h2>
            </header>
            <ul className="nl-principles__list">
              {copy.principles.items.map(([title, body], index) => (
                <li key={index} data-reveal style={{ "--d": `${index * 80}ms` } as React.CSSProperties}>
                  <span className="nl-principles__num">{ordinal(index + 1, lang)}</span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="nl-final" aria-labelledby="final-title">
          <div className="nl-final__inner" data-reveal>
            <Spark className="nl-final__spark" />
            <h2 id="final-title" className="nl-final__title">{copy.final.title}</h2>
            <p className="nl-lead">{copy.final.body}</p>
            <div className="nl-hero__ctas">
              <a className="nl-btn nl-btn--primary nl-btn--lg" href={startRoute}>{copy.final.primary}<ArrowUpRight className="nl-btn__icon" size={18} aria-hidden="true" /></a>
              <a className="nl-btn nl-btn--ghost nl-btn--lg" href="/demo">{copy.final.secondary}</a>
            </div>
          </div>
        </section>
      </div>

      <footer className="nl-footer">
        <div className="nl-shell nl-footer__grid">
          <div className="nl-footer__brand">
            <Wordmark width={92} />
            <p>{copy.footer.tagline}</p>
          </div>
          <nav aria-label={copy.footer.product}>
            <p className="nl-label">{copy.footer.product}</p>
            {links.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>
          <nav aria-label={copy.footer.portals}>
            <p className="nl-label">{copy.footer.portals}</p>
            <a href={startRoute}>{copy.start}</a>
            <a href="/demo">{copy.explore}</a>
            <a href="/login">{copy.signIn}</a>
          </nav>
        </div>
        <div className="nl-shell nl-footer__base">
          <p><ShieldCheck size={14} aria-hidden="true" />{copy.footer.note}</p>
          <p>{copy.footer.rights}</p>
          <a href="#top">{copy.footer.top}<ArrowUp size={14} aria-hidden="true" /></a>
        </div>
      </footer>
    </main>
  );
}
