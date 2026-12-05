"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, RotateCcw, Send, ShieldCheck, Sun, Moon, Menu, X, Network, Quote, Waypoints, Sparkles, Activity, Target, Brain, Layers3 } from "lucide-react";
import { conceptNames, diagnosticQuestions, learningConcepts, tutorEvidence, tutorExamples, type ExperienceTab, type LearningStage } from "../demo-data";
import { landingCopy, type LandingLanguage } from "../translations";
import { createLearningDemoState, masteryForConcept, recommendationForState, type LearningDemoState } from "../utils";
import { HeroUniverse } from "./hero-universe";
import { RevealPanels } from "./reveal-panels";
import "../styles.css";
import "../cinema.css";

const sectionLinks = ["platform", "how-it-works", "concepts", "tutor", "students", "faq"];
const tabs: ExperienceTab[] = ["diagnostic", "path", "progress"];
const stagePanels: Record<LearningStage, ExperienceTab> = { diagnose: "diagnostic", adapt: "path", reflect: "progress" };

export function LandingPage({ startRoute }: { startRoute: string }) {
  const [language, setLanguage] = useState<LandingLanguage>("en");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [demo, setDemo] = useState<LearningDemoState>(createLearningDemoState);
  const [audience, setAudience] = useState<"student" | "instructor">("student");
  const [menuOpen, setMenuOpen] = useState(false);
  const [visibleSections, setVisibleSections] = useState<string[]>([]);
  const [activeSection, setActiveSection] = useState("platform");
  const copy = landingCopy[language];
  const rtl = language === "ar";
  const recommendation = recommendationForState(demo);
  const reviewedCount = demo.answers.filter(Boolean).length;

  useEffect(() => {
    if (!("IntersectionObserver" in window)) {
      return;
    }
    document.querySelector(".landing")?.classList.add("landing--supports-reveal");
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const target = entry.target as HTMLElement;
          const revealId = target.id || target.querySelector<HTMLElement>(".landing__reveal")?.id || "";
          setVisibleSections((current) => current.includes(revealId) ? current : [...current, revealId]);
        }
      }
    }, { threshold: 0.08 });
    document.querySelectorAll<HTMLElement>(".landing [data-reveal]").forEach((section) => observer.observe(section));
    const navObserver = new IntersectionObserver((entries) => {
      const current = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (current) setActiveSection(current.target.id);
    }, { rootMargin: "-12% 0px -72% 0px", threshold: 0 });
    sectionLinks.forEach((id) => {
      const section = document.getElementById(id);
      if (section) navObserver.observe(section);
    });
    return () => { observer.disconnect(); navObserver.disconnect(); };
  }, []);

  const changeLanguage = () => setLanguage((current) => current === "en" ? "ar" : "en");
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
  };
  const selectTab = (tab: ExperienceTab) => setDemo((current) => ({ ...current, tab }));
  const updateAnswer = (questionIndex: number, answerIndex: number) => {
    const question = diagnosticQuestions[questionIndex];
    setDemo((current) => {
      const answers = [...current.answers];
      const selectedAnswers = [...current.selectedAnswers];
      answers[questionIndex] = answerIndex === question.correctIndex ? "correct" : "review";
      selectedAnswers[questionIndex] = answerIndex;
      return { ...current, answers, selectedAnswers, activeQuestion: questionIndex, selectedConcept: question.concept, tutorRevealed: true, tab: "diagnostic" };
    });
  };
  const selectQuestion = (questionIndex: number) => setDemo((current) => ({ ...current, activeQuestion: questionIndex }));
  const continueDiagnostic = () => setDemo((current) => {
    const next = current.answers.findIndex((answer, index) => answer === null && index > current.activeQuestion);
    if (next >= 0) return { ...current, activeQuestion: next };
    const firstUnanswered = current.answers.findIndex((answer) => answer === null);
    if (firstUnanswered >= 0) return { ...current, activeQuestion: firstUnanswered };
    return { ...current, stage: "adapt", tab: "path" };
  });
  const resetDemo = () => setDemo((current) => createLearningDemoState(current.tab));
  const showStage = (stage: LearningStage) => {
    setDemo((current) => ({ ...current, stage, tab: stagePanels[stage] }));
    document.getElementById("experience-title")?.focus();
  };

  return (
    <main className="landing" data-landing-theme={theme} dir={rtl ? "rtl" : "ltr"} lang={language}>
      <a className="landing__skip" href="#main-content">{rtl ? "انتقل إلى المحتوى" : "Skip to content"}</a>
      <header className="landing__header" onKeyDown={(event) => {
        if (event.key === "Escape" && menuOpen) {
          setMenuOpen(false);
          event.currentTarget.querySelector<HTMLButtonElement>(".landing__menu-toggle")?.focus();
        }
      }}>
        <a href="#platform" className="landing__logo" aria-label="Notch"><Image src={theme === "dark" ? "/brand/notch-on-dark.svg" : "/brand/notch-on-light.svg"} alt="Notch" width={110} height={34} priority /></a>
        <nav id="landing-navigation" className={`landing__nav ${menuOpen ? "is-open" : ""}`} aria-label={rtl ? "التنقل الرئيسي" : "Main navigation"}>
          {copy.nav.map((label, index) => <a href={`#${sectionLinks[index]}`} key={sectionLinks[index]} aria-current={activeSection === sectionLinks[index] ? "location" : undefined} onClick={() => setMenuOpen(false)}>{label}</a>)}
          <a className="landing__mobile-demo" href={copy.demoRoute}>{rtl ? "استكشف العرض" : "Explore Demo"}</a>
          <a className="landing__mobile-demo" href={copy.signInRoute}>{copy.signIn}</a>
        </nav>
        <div className="landing__controls">
          <button className="landing__icon-btn landing__language" type="button" onClick={changeLanguage} aria-label={rtl ? "Switch to English" : "التبديل إلى العربية"}>{rtl ? "EN" : "عربي"}</button>
          <button className="landing__icon-btn" type="button" onClick={toggleTheme} aria-label={theme === "dark" ? copy.themeDark : copy.themeLight}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button>
          <a className="landing__signin" href={copy.signInRoute}>{copy.signIn}</a>
          <a className="landing__nav-cta" href={startRoute}>{rtl ? "ابدأ الآن" : "Get Started"}<ArrowUpRight size={16} /></a>
          <button className="landing__menu-toggle landing__icon-btn" type="button" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-controls="landing-navigation" aria-label={menuOpen ? copy.menuClose : copy.menuOpen}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </header>

      <div id="main-content">
        <section className="landing__hero" id="platform" aria-labelledby="hero-title">
          <HeroUniverse language={language} startRoute={startRoute} />
        </section>

        <section className="notch-reveal-section" id="how-it-works" aria-labelledby="journey-title">
          <h2 id="journey-title">{rtl ? "تعلّم يتكيّف معك." : "Learning that adapts to you."}</h2>
          <RevealPanels language={language} state={demo} recommended={recommendation} onExplore={showStage} />
        </section>

        <section className="landing__experience" id="experience" aria-labelledby="experience-title" data-reveal>
          <div className="landing__experience-header"><div><p className="landing__eyebrow">{copy.experienceEyebrow}</p><h2 id="experience-title" tabIndex={-1}>{copy.experienceTitle}</h2><p>{copy.experienceBody}</p></div><button className="landing__reset" type="button" onClick={resetDemo}><RotateCcw size={15} />{copy.restart}</button></div>
          <div className="landing__experience-frame"><div className="landing__experience-toolbar"><div className="landing__app-mark"><Image src="/brand/notch-icon.svg" alt="" width={22} height={22} /><span>NOTCH <small>{rtl ? "مساحة التعلّم" : "LEARNING SPACE"}</small></span></div><span className="landing__sample-badge"><span />{copy.sampleData}</span></div>
            <div className="landing__experience-tabs" role="tablist" aria-label={rtl ? "عرض توضيحي للتعلّم" : "Learning demonstration"}>{tabs.map((tab, index) => <button id={`experience-tab-${tab}`} key={tab} type="button" role="tab" aria-selected={demo.tab === tab} aria-controls="experience-panel" className={demo.tab === tab ? "is-active" : ""} onClick={() => selectTab(tab)}><ExperienceIcon tab={tab} />{copy.experienceTabs[index === 2 ? 4 : index]}</button>)}</div>
            <div id="experience-panel" role="tabpanel" aria-labelledby={`experience-tab-${demo.tab}`} className="landing__experience-panel" key={demo.tab}>
              {demo.tab === "diagnostic" && <DiagnosticView copy={copy} language={language} state={demo} onAnswer={updateAnswer} onSelectQuestion={selectQuestion} onContinue={continueDiagnostic} />}
              {demo.tab === "path" && <PathView copy={copy} language={language} state={demo} recommended={recommendation} onSelect={(id) => { setDemo((current) => ({ ...current, selectedConcept: id })); document.getElementById("concepts-title")?.focus(); }} />}
              {demo.tab === "progress" && <ProgressView copy={copy} language={language} state={demo} reviewedCount={reviewedCount} recommended={recommendation} />}
            </div>
            <div className="landing__experience-footer"><span><ShieldCheck size={14} />{copy.sampleData}</span><button type="button" onClick={resetDemo}><RotateCcw size={13} />{copy.restart}</button></div>
          </div>
        </section>

        <section className="notch-editorial" id="concepts" aria-labelledby="concepts-title">
          <div className="notch-editorial__copy">
            <h2 id="concepts-title" tabIndex={-1}>{rtl ? "كل مفهوم يرتبط بغيره." : "See how ideas connect."}</h2>
            <p>{rtl ? "اختر مفهومًا لاستكشاف متطلباته وما يمكنك دراسته بعده." : "Select a concept to see what it builds on and what you could study next."}</p>
            <span>{copy.sampleData}</span>
          </div>
          <div className="notch-editorial__preview"><GraphView copy={copy} language={language} state={demo} onSelect={(id) => setDemo((current) => ({ ...current, selectedConcept: id }))} /></div>
        </section>

        <section className="notch-editorial notch-editorial--tutor" id="tutor" aria-labelledby="tutor-title">
          <div className="notch-editorial__copy">
            <h2 id="tutor-title" tabIndex={-1}>{rtl ? "اسأل بلغتك." : "Ask in your own language."}</h2>
            <p>{rtl ? "جرّب محادثة بالعربية أو الإنجليزية، وتتبّع الإجابة إلى مصدرها في المقرر." : "Try a conversation in Arabic or English and trace the answer back to its course source."}</p>
          </div>
          <div className="notch-editorial__preview"><TutorView copy={copy} language={language} state={demo} onReveal={(prompt) => setDemo((current) => ({ ...current, tutorPrompt: prompt, tutorRevealed: true }))} onReset={() => setDemo((current) => ({ ...current, tutorPrompt: 0, tutorRevealed: false, tutorTranslation: false }))} onSelectConcept={(id) => setDemo((current) => ({ ...current, selectedConcept: id }))} onToggleTranslation={() => setDemo((current) => ({ ...current, tutorTranslation: !current.tutorTranslation }))} /></div>
        </section>

        <section className="landing__audience section-shell" id="students" aria-labelledby="audience-title" data-reveal>
          <div className={`landing__reveal ${visibleSections.includes("students") ? "is-visible" : ""}`}><p className="landing__eyebrow">{copy.audienceEyebrow}</p><h2 id="audience-title">{copy.audienceTitle}</h2></div>
          <div className="landing__audience-layout"><div className="landing__audience-tabs" role="tablist" aria-label={rtl ? "تجارب المنصة" : "Platform experiences"}>{copy.audienceTabs.map((label, index) => { const selected = audience === (index === 0 ? "student" : "instructor"); return <button id={`audience-tab-${index}`} key={label} type="button" role="tab" aria-selected={selected} aria-controls="audience-panel" onClick={() => setAudience(index === 0 ? "student" : "instructor")} className={selected ? "is-active" : ""}><span>0{index + 1}</span>{label}<ArrowRight size={16} /></button>; })}</div>
            <AudiencePreview copy={copy} language={language} role={audience} state={demo} recommended={recommendation} onExplore={() => { selectTab(audience === "student" ? "path" : "progress"); document.getElementById("experience-title")?.focus(); }} onTutor={() => document.getElementById("tutor-title")?.focus()} onSelectConcept={(id) => setDemo((current) => ({ ...current, selectedConcept: id }))} />
          </div>
        </section>

        <section className="landing__trust" aria-labelledby="trust-title" data-reveal><div className="landing__trust-inner"><div className={`landing__reveal ${visibleSections.includes("trust") ? "is-visible" : ""}`} id="trust"><p className="landing__eyebrow">{copy.trustEyebrow}</p><h2 id="trust-title">{copy.trustTitle}</h2></div><div className="landing__trust-list">{copy.trustItems.map(([title, description], index) => <article key={title}><span>0{index + 1}</span><div><h3>{title}</h3><p>{description}</p></div><ShieldCheck size={17} /></article>)}</div></div></section>

        <section className="landing__faq section-shell" id="faq" aria-labelledby="faq-title" data-reveal><div className={`landing__reveal ${visibleSections.includes("faq") ? "is-visible" : ""}`}><p className="landing__eyebrow">{copy.faqEyebrow}</p><h2 id="faq-title">{copy.faqTitle}</h2></div><div className="landing__faq-list">{copy.faqs.map(([question, response]) => <details key={question} className="landing__faq-item"><summary>{question}<ChevronDown size={18} /></summary><p>{response}</p></details>)}</div></section>

        <section className="landing__final"><div className="landing__final-pattern" aria-hidden="true" /><p className="landing__eyebrow">{copy.finalEyebrow}</p><h2>{copy.finalTitle}</h2><p>{copy.finalBody}</p><a className="landing__primary-btn" href={startRoute}>{rtl ? "ابدأ التعلّم" : "Start Learning"}<ArrowUpRight size={17} /></a><Image src={theme === "dark" ? "/brand/notch-on-dark.svg" : "/brand/notch-on-light.svg"} alt="Notch" width={78} height={26} /></section>
      </div>
      <footer className="landing__footer"><a href="#platform" className="landing__logo"><Image src={theme === "dark" ? "/brand/notch-on-dark.svg" : "/brand/notch-on-light.svg"} alt="Notch" width={80} height={25} /></a><p>{copy.footerNote}</p><div><a href={copy.demoRoute}>{rtl ? "استكشف العرض" : "Explore Demo"}</a><a href="#platform">{copy.backTop}<ArrowUpRight size={14} /></a></div></footer>
    </main>
  );
}

function getConceptName(id: string, language: LandingLanguage) { const index = learningConcepts.findIndex((concept) => concept.id === id); return conceptNames[language][index] ?? conceptNames.en[0]; }
function ExperienceIcon({ tab }: { tab: ExperienceTab }) { const props = { size: 16, "aria-hidden": true as const }; if (tab === "diagnostic") return <Target {...props} />; if (tab === "path") return <Waypoints {...props} />; if (tab === "graph") return <Network {...props} />; if (tab === "tutor") return <Sparkles {...props} />; return <Activity {...props} />; }

function DiagnosticView({ copy, language, state, onAnswer, onSelectQuestion, onContinue, compact = false }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; onAnswer: (questionIndex: number, answerIndex: number) => void; onSelectQuestion: (questionIndex: number) => void; onContinue: () => void; compact?: boolean }) {
  const index = state.activeQuestion;
  const question = diagnosticQuestions[index];
  const answer = state.answers[index];
  const selectedAnswer = state.selectedAnswers[index];
  const isAr = language === "ar";
  const allAnswered = state.answers.every(Boolean);
  const otherLearner: LearningDemoState = {
    ...state,
    answers: state.answers.map((result, questionIndex) =>
      questionIndex === index ? (answer === "correct" ? "review" : "correct") : result),
  };
  return <div className={`landing__diagnostic ${compact ? "is-compact" : ""}`}><div className="landing__diagnostic-question"><div className="landing__panel-kicker"><Target size={15} />{copy.diagnosticTitle}<span>{copy.diagnosticStep} {isAr ? `${index + 1} / ${diagnosticQuestions.length}` : `${index + 1} / ${diagnosticQuestions.length}`}</span></div><h3>{question.prompt[language]}</h3><fieldset><legend>{copy.selectAnswer}</legend>{question.choices[language].map((choice, choiceIndex) => <label key={choice} className={`landing__choice ${answer && choiceIndex === question.correctIndex ? "is-correct" : ""} ${answer === "review" && choiceIndex !== question.correctIndex ? "is-faded" : ""}`}><input type="radio" name={`diagnostic-${compact ? "journey" : "experience"}-${index}`} checked={selectedAnswer === choiceIndex} onChange={() => onAnswer(index, choiceIndex)} /><span className="landing__choice-dot" />{choice}{answer && choiceIndex === question.correctIndex && <Check size={15} />}</label>)}</fieldset>{answer && <div className={`landing__answer-feedback ${answer === "correct" ? "is-correct" : ""}`} role="status"><strong>{answer === "correct" ? copy.correct : copy.review}</strong><p>{question.explanation[language]}</p><p>{answer === "correct" ? copy.correctFeedback : copy.reviewFeedback}</p></div>}<div className="landing__diagnostic-actions">{diagnosticQuestions.map((item, questionIndex) => <button key={item.concept} type="button" aria-label={`${copy.diagnosticStep} ${questionIndex + 1}`} aria-pressed={index === questionIndex} onClick={() => onSelectQuestion(questionIndex)} className={`landing__question-dot ${state.answers[questionIndex] ? "has-answer" : ""}`} />)}<button type="button" className="landing__quiet-link" disabled={!answer} onClick={onContinue}>{allAnswered ? copy.seeResults : copy.nextQuestion}<ArrowRight size={14} /></button></div></div><MiniCourseGraph language={language} state={state} />{answer && <div className="notch-comparison" aria-live="polite">
        <strong>{isAr ? "المقرر نفسه، خطوتان مختلفتان" : "Same course, different next steps"}</strong>
        <dl>
          <div><dt>{isAr ? "مسارك في المثال" : "Your sample path"}</dt><dd>{getConceptName(recommendationForState(state), language)}</dd></div>
          <div><dt>{isAr ? "طالب بإجابة مختلفة" : "Learner with a different answer"}</dt><dd>{getConceptName(recommendationForState(otherLearner), language)}</dd></div>
        </dl>
      </div>}</div>;
}

function MiniCourseGraph({ language, state }: { language: LandingLanguage; state: LearningDemoState }) {
  return <div className="landing__mini-graph"><div className="landing__mini-graph-top"><span>{language === "ar" ? "مفاهيم مرتبطة" : "CONNECTED IDEAS"}</span><Network size={15} /></div>{learningConcepts.slice(0, 4).map((concept, index) => <div key={concept.id} className={`landing__mini-concept ${state.selectedConcept === concept.id ? "is-current" : ""}`}><span className="landing__mini-link" /><span className="landing__mini-dot" /><span>{getConceptName(concept.id, language)}</span><small>{masteryForConcept(concept.id, state)}%</small>{index < 3 && <i />}</div>)}</div>;
}

function PathView({ copy, language, state, recommended, onSelect, compact = false }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; recommended: string; onSelect: (id: string) => void; compact?: boolean }) {
  const isAr = language === "ar";
  const ordered = learningConcepts;
  return (
    <div className={`landing__path-view ${compact ? "is-compact" : ""}`}>
      <div className="landing__view-heading">
        <div><p className="landing__panel-kicker"><Waypoints size={15} />{copy.pathHeading}</p><p>{copy.pathDescription}</p></div>
        <span className="landing__recommend-pill"><Sparkles size={13} />{copy.recommendation}: {getConceptName(recommended, language)}</span>
      </div>
      <div className="landing__path-track">
        {ordered.map((concept, index) => {
          const value = masteryForConcept(concept.id, state);
          const isNext = concept.id === recommended;
          const answerIndex = learningConcepts.findIndex((item) => item.id === concept.id) - 2;
          const checked = state.answers[answerIndex];
          const number = isAr ? (index + 1).toLocaleString("ar-EG", { minimumIntegerDigits: 2 }) : `0${index + 1}`;
          return <button type="button" key={concept.id} className={`landing__path-card ${isNext ? "is-next" : ""} ${checked === "review" ? "is-review" : ""}`} onClick={() => onSelect(concept.id)}>
            <span className="landing__path-index">{number}</span><strong>{getConceptName(concept.id, language)}</strong>
            <span className="landing__path-meter"><i style={{ width: `${value}%` }} /></span>
            <small>{checked === "review" ? copy.reviewLabel : isNext ? copy.recommendation : value > 70 ? copy.readyLabel : copy.upcomingLabel}</small>
            {index < ordered.length - 1 && <span className="landing__path-join" aria-hidden="true" />}
          </button>;
        })}
      </div>
      <div className="landing__path-next"><div><span>{copy.nextAction}</span><strong>{getConceptName(recommended, language)}</strong></div><button type="button" onClick={() => onSelect(recommended)}>{isAr ? "استكشف المفهوم" : "Explore concept"}<ArrowRight size={14} /></button></div>
    </div>
  );
}
function GraphView({ copy, language, state, onSelect }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; onSelect: (id: string) => void }) {
  const selected = learningConcepts.find((concept) => concept.id === state.selectedConcept) ?? learningConcepts[2];
  const mastery = masteryForConcept(selected.id, state);
  const incoming = selected.dependsOn;
  const outgoing = learningConcepts.filter((concept) => concept.dependsOn.includes(selected.id));
  const nextConcept = recommendationForState(state);
  return <div className="landing__graph-view"><div className="landing__view-heading"><div><p className="landing__panel-kicker"><Network size={15} />{copy.graphHeading}</p><p>{copy.graphDescription}</p></div><label className="landing__concept-select"><span className="sr-only">{copy.graphSelect}</span><select value={selected.id} onChange={(event) => onSelect(event.target.value)}>{learningConcepts.map((concept) => <option key={concept.id} value={concept.id}>{getConceptName(concept.id, language)}</option>)}</select><ChevronDown size={15} /></label></div><div className="landing__graph-layout"><div className="landing__graph-canvas" role="group" aria-label={copy.graphHeading}><div className="landing__graph-rings" aria-hidden="true" /><svg viewBox="0 0 500 270" preserveAspectRatio="none" role="img" aria-label={copy.graphDescription}><title>{copy.graphHeading}</title>{learningConcepts.flatMap((concept) => concept.dependsOn.map((dependency) => { const from = learningConcepts.findIndex((item) => item.id === dependency); const to = learningConcepts.findIndex((item) => item.id === concept.id); const x1 = 70 + from * 90; const x2 = 70 + to * 90; const y1 = 70.2 + (from % 2) * 97.2; const y2 = 70.2 + (to % 2) * 97.2; return <path key={`${dependency}-${concept.id}`} d={`M${x1} ${y1} C${x1 + 40} ${y1}, ${x2 - 40} ${y2}, ${x2} ${y2}`} className={`landing__graph-edge ${selected.id === dependency || selected.id === concept.id ? "is-active" : ""}`} />; }))}</svg>{learningConcepts.map((concept, index) => { const value = masteryForConcept(concept.id, state); const selectedNode = selected.id === concept.id; return <button type="button" key={concept.id} className={`landing__graph-node ${selectedNode ? "is-selected" : ""} ${value < 45 ? "is-gap" : ""}`} style={{ left: `${14 + index * 18}%`, top: `${26 + (index % 2) * 36}%`, "--graph-progress": `${value}%` } as React.CSSProperties} onClick={() => onSelect(concept.id)} aria-pressed={selectedNode} aria-label={`${getConceptName(concept.id, language)}, ${value}%`} title={`${copy.buildsOn}: ${concept.dependsOn.map((id) => getConceptName(id, language)).join(", ") || "—"}`}><span>{index === 0 ? <Layers3 size={17} /> : index === 3 ? <Brain size={17} /> : index + 1}</span><strong>{getConceptName(concept.id, language)}</strong><small>{value}%</small></button>; })}</div><aside className="landing__graph-detail"><span className="landing__detail-symbol"><Network size={18} /></span><p className="landing__panel-kicker">{copy.conceptMastery}</p><h3>{getConceptName(selected.id, language)}</h3><div className="landing__detail-score"><strong>{mastery}%</strong><span className={mastery < 45 ? "is-gap" : ""}>{mastery < 45 ? copy.reviewLabel : copy.readyLabel}</span></div><div className="landing__detail-meter"><i style={{ width: `${mastery}%` }} /></div><div className="landing__relationship"><strong>{copy.buildsOn}</strong>{incoming.length ? incoming.map((id) => <button type="button" key={id} onClick={() => onSelect(id)}>{getConceptName(id, language)}<ArrowRight size={12} /></button>) : <span>—</span>}</div><div className="landing__relationship"><strong>{copy.supports}</strong>{outgoing.length ? outgoing.map((concept) => <button type="button" key={concept.id} onClick={() => onSelect(concept.id)}>{getConceptName(concept.id, language)}<ArrowRight size={12} /></button>) : <span>—</span>}</div><div className="landing__relationship"><strong>{copy.nextAction}</strong><button type="button" onClick={() => onSelect(nextConcept)}>{getConceptName(nextConcept, language)}<ArrowRight size={12} /></button></div><button type="button" className="landing__quiet-link" onClick={() => onSelect("transformations")}><RotateCcw size={13} />{language === "ar" ? "إعادة تحديد المفهوم" : "Reset selection"}</button></aside></div></div>;
}

function TutorView({ copy, language, state, onReveal, onReset, onSelectConcept, onToggleTranslation }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; onReveal: (prompt: number) => void; onReset: () => void; onSelectConcept: (id: string) => void; onToggleTranslation: () => void }) {
  const isAr = language === "ar";
  const selected = learningConcepts.find((concept) => concept.id === state.selectedConcept) ?? learningConcepts[2];
  const tutorAnswer = state.tutorPrompt === 2 ? copy.tutorNoEvidence : state.tutorPrompt === 1 ? copy.tutorResponse : isAr ? tutorExamples[0].answerAr : tutorExamples[0].answerEn;
  return <div className="landing__tutor-view"><div className="landing__view-heading"><div><p className="landing__panel-kicker"><Sparkles size={15} />{copy.tutorHeading}</p><p>{copy.tutorDisclosure}</p></div><span className="landing__scripted-tag"><span />{isAr ? "مثال مكتوب" : "SCRIPTED EXAMPLE"}</span></div><div className="landing__tutor-prompts" aria-label={isAr ? "أسئلة مقترحة" : "Suggested questions"}>{copy.tutorPrompts.map((prompt, index) => <button type="button" key={prompt} aria-pressed={state.tutorPrompt === index} onClick={() => onReveal(index)}>{prompt}</button>)}</div><div className="landing__chat"><div className="landing__chat-question"><span>{isAr ? "سؤال توضيحي · مثال مكتوب" : "SAMPLE STUDENT QUESTION"}</span><p dir={state.tutorPrompt === 0 ? "rtl" : isAr ? "rtl" : "ltr"} lang={state.tutorPrompt === 0 ? "ar" : language}>{copy.tutorPrompts[state.tutorPrompt]}</p></div>{state.tutorRevealed ? <div className="landing__chat-answer"><div className="landing__answer-avatar"><Image src="/brand/notch-icon.svg" alt="" width={20} height={20} /></div><div><span>{isAr ? "مساعد Notch · إجابة مكتوبة مسبقاً" : "NOTCH TUTOR · SCRIPTED RESPONSE"}</span><p className="landing__typed-answer" lang={language}>{tutorAnswer}</p>{state.tutorPrompt === 0 && state.tutorTranslation && <p className="landing__translation" lang={isAr ? "en" : "ar"} dir={isAr ? "ltr" : "rtl"}>{isAr ? tutorExamples[0].answerEn : tutorExamples[0].answerAr}</p>}{state.tutorPrompt === 0 && <button type="button" onClick={onToggleTranslation}>{state.tutorTranslation ? copy.hideTranslation : copy.showTranslation}</button>}{state.tutorPrompt !== 2 && <details className="landing__chat-citation"><summary><Quote size={14} />{copy.tutorCite}</summary><span><strong>{copy.tutorSource} · {isAr ? "الجبر الخطي · التحويلات" : tutorEvidence.title}</strong><small>{isAr ? "ص." : "p."} {isAr ? "١٢" : tutorEvidence.page} · {isAr ? tutorEvidence.excerptAr : tutorEvidence.excerpt}</small></span></details>}<div className="landing__tutor-related"><strong>{copy.tutorRelated}</strong>{selected.dependsOn.map((id) => <button type="button" key={id} onClick={() => onSelectConcept(id)}>{getConceptName(id, language)}<ArrowRight size={12} /></button>)}{learningConcepts.filter((concept) => concept.dependsOn.includes(selected.id)).map((concept) => <button type="button" key={concept.id} onClick={() => onSelectConcept(concept.id)}>{getConceptName(concept.id, language)}<ArrowRight size={12} /></button>)}</div></div></div> : <button type="button" className="landing__tutor-send" onClick={() => onReveal(state.tutorPrompt)}><span>{copy.tutorPrompts[state.tutorPrompt]}</span><i><Send size={15} /></i></button>}</div><div className="landing__tutor-composer"><span>{copy.tutorDisclosure}</span><button type="button" onClick={onReset}><RotateCcw size={13} />{copy.tutorReset}</button></div><p className="landing__demo-disclosure"><ShieldCheck size={14} />{copy.tutorDisclosure}</p></div>;
}

function ProgressView({ copy, language, state, reviewedCount, recommended, compact = false }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; reviewedCount: number; recommended: string; compact?: boolean }) {
  const reviewed = learningConcepts.filter((concept) => state.answers[learningConcepts.findIndex((item) => item.id === concept.id) - 2]);
  const accuracy = reviewed.length ? Math.round((reviewed.filter((concept) => state.answers[learningConcepts.findIndex((item) => item.id === concept.id) - 2] === "correct").length / reviewed.length) * 100) : 0;
  return <div className={`landing__progress-view ${compact ? "is-compact" : ""}`}><div className="landing__view-heading"><div><p className="landing__panel-kicker"><Activity size={15} />{copy.progressHeading}</p><p>{copy.progressCaption}</p></div><span className="landing__progress-period">{language === "ar" ? "معاينة" : "PREVIEW"}</span></div><div className="landing__progress-stats"><div><span>{copy.conceptsReviewed}</span><strong>{reviewedCount}<small> / 2</small></strong><div className="landing__stat-bars">{[0, 1].map((index) => <i key={index} className={state.answers[index] ? "is-filled" : ""} />)}</div></div><div><span>{language === "ar" ? "إجابات صحيحة" : "Sample accuracy"}</span><strong>{reviewedCount ? `${accuracy}%` : "—"}</strong><small>{reviewedCount ? language === "ar" ? "حسب الإجابات المختارة" : "from selected answers" : copy.noAnswerLabel}</small></div><div><span>{copy.nextAction}</span><strong className="landing__progress-next">{getConceptName(recommended, language)}</strong><small>{copy.reviewLabel}</small></div></div><div className="landing__progress-chart"><div className="landing__chart-heading"><span>{language === "ar" ? "إتقان المفاهيم" : "CONCEPT UNDERSTANDING"}</span><span>{copy.sampleData}</span></div><div className="landing__chart-bars">{learningConcepts.map((concept) => { const mastery = masteryForConcept(concept.id, state); return <div key={concept.id} title={`${getConceptName(concept.id, language)} ${mastery}%`}><span><i style={{ height: `${mastery}%` }} /></span><strong>{mastery}%</strong><small>{getConceptName(concept.id, language)}</small></div>; })}</div></div>{!compact && <p className="landing__progress-tip"><Sparkles size={15} />{copy.progressTip}</p>}</div>;
}

function AudiencePreview({ copy, language, role, state, recommended, onExplore, onTutor, onSelectConcept }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; role: "student" | "instructor"; state: LearningDemoState; recommended: string; onExplore: () => void; onTutor: () => void; onSelectConcept: (id: string) => void }) {
  const isStudent = role === "student";
  const reviewConcepts = learningConcepts.filter((concept) => masteryForConcept(concept.id, state) < 50);
  return <article className="landing__audience-panel" id="audience-panel" role="tabpanel" aria-labelledby={isStudent ? "audience-tab-0" : "audience-tab-1"} key={role}><div className="landing__audience-appbar"><div><Image src="/brand/notch-icon.svg" alt="" width={19} height={19} /><span>{isStudent ? (language === "ar" ? "مساحة الطالب" : "STUDENT SPACE") : (language === "ar" ? "مساحة المدرس" : "INSTRUCTOR SPACE")}</span></div><span>{copy.sampleData}</span></div>{isStudent ? <StudentPreview copy={copy} language={language} state={state} recommended={recommended} onExplore={onExplore} onTutor={onTutor} onSelectConcept={onSelectConcept} /> : <InstructorPreview copy={copy} language={language} state={state} reviewConcepts={reviewConcepts} onSelectConcept={onSelectConcept} />}<div className="landing__audience-bottom"><p>{copy.audienceDisclosure}</p><button type="button" onClick={onExplore}>{copy.demo}<ArrowUpRight size={14} /></button></div></article>;
}

function StudentPreview({ copy, language, state, recommended, onExplore, onTutor, onSelectConcept }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; recommended: string; onExplore: () => void; onTutor: () => void; onSelectConcept: (id: string) => void }) {
  const [expandedConcept, setExpandedConcept] = useState<string | null>(null);
  const nextActivity = getConceptName(recommended, language);
  const expanded = learningConcepts.find((concept) => concept.id === expandedConcept);
  return <div className="landing__student-preview"><div className="landing__student-welcome"><div><span>{language === "ar" ? "مرحباً بعودتك" : "WELCOME BACK"}</span><h3>{language === "ar" ? "مسارك يتقدم" : "Your learning path"}</h3></div><div className="landing__student-avatar">S</div></div><div className="landing__student-summary"><div><span>{language === "ar" ? "مفاهيم تمت مراجعتها" : "CONCEPTS REVIEWED"}</span><strong>{state.answers.filter(Boolean).length} <small>/ {diagnosticQuestions.length}</small></strong></div><button className="landing__student-progress" type="button" onClick={onExplore} aria-label={language === "ar" ? "عرض التقدم" : "Open progress view"}><i style={{ width: `${state.answers.filter(Boolean).length / diagnosticQuestions.length * 100}%` }} /></button></div><div className="landing__student-recommendation"><div><span className="landing__recommend-icon"><Sparkles size={15} /></span><span><small>{copy.recommendation.toUpperCase()}</small><strong>{nextActivity}</strong><small>{language === "ar" ? "مبني على فهمك للمتطلبات السابقة" : "Builds on your prerequisite progress"}</small></span></div><button type="button" onClick={onExplore}>{language === "ar" ? "ابدأ" : "Start"}<ArrowRight size={13} /></button></div><div className="landing__student-revision"><span>{language === "ar" ? "للمراجعة · اختر مفهوماً" : "REVISIT · SELECT A CONCEPT"}</span><div>{learningConcepts.filter((concept) => masteryForConcept(concept.id, state) < 60).slice(0, 3).map((concept) => <button type="button" key={concept.id} aria-expanded={expandedConcept === concept.id} onClick={() => { onSelectConcept(concept.id); setExpandedConcept(expandedConcept === concept.id ? null : concept.id); }}>{getConceptName(concept.id, language)}<small>{masteryForConcept(concept.id, state)}%</small></button>)}</div>{expanded && <p>{getConceptName(expanded.id, language)} · {masteryForConcept(expanded.id, state)}% · {masteryForConcept(expanded.id, state) < 50 ? copy.reviewLabel : copy.readyLabel}</p>}</div><div className="landing__student-tutor"><Sparkles size={14} /><span>{language === "ar" ? "اسأل مساعد المقرر" : "Ask your course tutor"}</span><button type="button" aria-label={copy.experienceTabs[3]} onClick={onTutor}><ArrowUpRight size={14} /></button></div></div>;
}

function InstructorPreview({ copy, language, state, reviewConcepts, onSelectConcept }: { copy: (typeof landingCopy)[LandingLanguage]; language: LandingLanguage; state: LearningDemoState; reviewConcepts: typeof learningConcepts[number][]; onSelectConcept: (id: string) => void }) {
  const [selectedGroup, setSelectedGroup] = useState(0);
  const groups = [["0–39%", 4], ["40–69%", 8], ["70–100%", 13]] as const;
  const distribution = groups.map(([, count]) => count);
  return <div className="landing__instructor-preview"><div className="landing__instructor-title"><div><span>{language === "ar" ? "ملخص المقرر" : "COURSE OVERVIEW"}</span><h3>{language === "ar" ? "مقدمة في الذكاء الاصطناعي" : "Introduction to AI"}</h3></div><span className="landing__analytics-period">{language === "ar" ? "هذا الفصل" : "THIS SEMESTER"}</span></div><div className="landing__analytics-grid"><div className="landing__analytics-card"><span>{language === "ar" ? "توزيع فهم المفاهيم" : "CLASS MASTERY DISTRIBUTION"}</span><div className="landing__distribution">{groups.map(([label], index) => <button type="button" className={selectedGroup === index ? "is-selected" : ""} aria-pressed={selectedGroup === index} title={`${label} · ${distribution[index]} ${language === "ar" ? "طلاب توضيحيون" : "sample learners"}`} aria-label={`${label}, ${distribution[index]} ${language === "ar" ? "طلاب" : "learners"}`} key={label} onClick={() => setSelectedGroup(index)}><strong>{distribution[index]}</strong><span><i style={{ width: `${distribution[index] * 8}%` }} /></span><small>{label}</small></button>)}</div><p className="landing__analytics-insight">{language === "ar" ? `النطاق المحدد: ${groups[selectedGroup][0]} · توزيع توضيحي` : `Selected band: ${groups[selectedGroup][0]} · illustrative distribution`}</p></div><div className="landing__analytics-card"><span>{language === "ar" ? "مفاهيم شائعة للمراجعة · اختر مفهوماً" : "COMMON REVIEW AREAS · SELECT A CONCEPT"}</span><div className="landing__difficulty">{(reviewConcepts.length ? reviewConcepts : learningConcepts.slice(3)).slice(0, 3).map((concept) => <button type="button" title={`${getConceptName(concept.id, language)} · ${100 - masteryForConcept(concept.id, state)}% ${language === "ar" ? "فجوة توضيحية" : "illustrative gap"}`} aria-pressed={state.selectedConcept === concept.id} key={concept.id} onClick={() => onSelectConcept(concept.id)}><span>{getConceptName(concept.id, language)}</span><i style={{ width: `${Math.min(90, 100 - masteryForConcept(concept.id, state))}%` }} /><small>{100 - masteryForConcept(concept.id, state)}%</small></button>)}</div></div></div><div className="landing__analytics-footer"><Network size={15} /><span>{language === "ar" ? "تظهر المراجعة بوضوح عبر علاقات المتطلبات السابقة" : "Concept relationships help highlight shared prerequisites."}</span><span className="landing__analytics-sample">{copy.sampleData}</span></div></div>;
}

