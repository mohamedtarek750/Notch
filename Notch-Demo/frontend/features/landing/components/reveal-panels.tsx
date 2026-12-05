"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Minus, Plus } from "lucide-react";
import { conceptNames, diagnosticQuestions, learningConcepts, learningStages, type LearningStage } from "../demo-data";
import type { LandingLanguage } from "../translations";
import { masteryForConcept, type LearningDemoState } from "../utils";

const panels = {
  en: [
    ["Diagnose", "Discover what you know.", "A short assessment makes it easier to see which concepts need attention."],
    ["Adapt", "Follow your own learning path.", "See how prerequisites shape the course recommendation."],
    ["Reflect", "See how far you have come.", "Track what you’ve practiced and see what to work on next."],
  ],
  ar: [
    ["التقييم", "اكتشف ما تعرفه.", "يساعدك تقييم قصير على معرفة المفاهيم التي تحتاج إلى مراجعة."],
    ["التكيّف", "اتبع مسار تعلّم يناسبك.", "شاهد كيف تحدّد المتطلبات السابقة توصيتك التالية في المقرر."],
    ["التأمل", "شاهد مدى تقدّمك.", "تابع ما تدرّبت عليه واعرف ما يمكنك العمل عليه لاحقًا."],
  ],
};

export function RevealPanels({ language, state, recommended, onExplore }: {
  language: LandingLanguage;
  state: LearningDemoState;
  recommended: string;
  onExplore: (stage: LearningStage) => void;
}) {
  const [opened, setOpened] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const ar = language === "ar";
  const active = hovered ?? opened;

  return (
    <div className="notch-reveals">
      {panels[language].map(([stage, title, description], index) => (
        <article key={index} className="notch-reveal" data-active={active === index}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(index); }}
          onPointerLeave={() => setHovered(null)}>
          <div className="notch-reveal__heading">
            <span>{stage}</span>
            <button type="button" className="notch-reveal__toggle" aria-controls={`notch-reveal-${index}`}
              aria-expanded={active === index} aria-label={`${active === index ? (ar ? "إخفاء المعاينة" : "Hide preview") : (ar ? "عرض المعاينة" : "Show preview")}: ${stage}`}
              onClick={() => { setOpened(active === index ? null : index); setHovered(null); }}>
              {active === index ? <Minus size={20} /> : <Plus size={20} />}
            </button>
          </div>
          <h3>{title}</h3>
          <div className="notch-reveal__scene" id={`notch-reveal-${index}`} aria-hidden={active !== index}>
            <span>{ar ? "مثال توضيحي" : "Illustrative preview"}</span>
            {index === 0 && <>
              <strong>{diagnosticQuestions[0].prompt[language]}</strong>
              <ul>{diagnosticQuestions[0].choices[language].map((choice, choiceIndex) =>
                <li key={choice}>{choice}{choiceIndex === diagnosticQuestions[0].correctIndex && <Check size={17} />}</li>
              )}</ul>
            </>}
            {index === 1 && <ol>{learningConcepts.map((concept, conceptIndex) =>
              <li key={concept.id} data-next={concept.id === recommended}><i />{conceptNames[language][conceptIndex]}{concept.id === recommended && <small>{ar ? "التالي" : "Next"}</small>}</li>
            )}</ol>}
            {index === 2 && <ul className="notch-reveal__bars">{learningConcepts.map((concept, conceptIndex) => {
              const mastery = masteryForConcept(concept.id, state);
              return <li key={concept.id}><span>{conceptNames[language][conceptIndex]}</span><span>{mastery}%</span><i style={{ "--mastery": `${mastery}%` } as React.CSSProperties} /></li>;
            })}</ul>}
          </div>
          <div className="notch-reveal__footer">
            <p>{description}</p>
            <button type="button" onClick={() => onExplore(learningStages[index])}
              aria-label={`${ar ? "جرّب" : "Try"} ${stage}`}><ArrowUpRight size={23} /></button>
          </div>
        </article>
      ))}
    </div>
  );
}
