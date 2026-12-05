import { diagnosticQuestions, learningConcepts, type ExperienceTab } from "./demo-data";

export type SampleAnswer = "correct" | "review" | null;

export type LearningDemoState = {
  answers: SampleAnswer[];
  selectedAnswers: (number | null)[];
  activeQuestion: number;
  stage: "diagnose" | "adapt" | "reflect";
  tab: ExperienceTab;
  selectedConcept: string;
  tutorRevealed: boolean;
  tutorTranslation: boolean;
  tutorPrompt: number;
};

export function createLearningDemoState(tab: ExperienceTab = "diagnostic"): LearningDemoState {
  return {
    answers: [null, null],
    selectedAnswers: [null, null],
    activeQuestion: 0,
    stage: "diagnose",
    tab,
    selectedConcept: "transformations",
    tutorRevealed: false,
    tutorTranslation: false,
    tutorPrompt: 0,
  };
}

export function masteryForConcept(conceptId: string, state: LearningDemoState): number {
  const baseline = learningConcepts.find((concept) => concept.id === conceptId)?.mastery ?? 0;
  const questionIndex = learningConcepts.findIndex((concept) => concept.id === conceptId) - 2;
  if (questionIndex < 0) return baseline;
  const answer = state.answers[questionIndex];
  if (answer === null || answer === undefined) return baseline;
  return answer === "correct" ? Math.min(100, baseline + 20) : Math.max(0, baseline - 8);
}

export function recommendationForState(state: LearningDemoState): string {
  const review = diagnosticQuestions.find((_, index) => state.answers[index] === "review");
  if (review) return review.concept;

  const gap = learningConcepts.find((concept) => {
    const question = diagnosticQuestions.findIndex((item) => item.concept === concept.id);
    return state.answers[question] !== "correct" && masteryForConcept(concept.id, state) < 50;
  });
  return gap?.id ?? learningConcepts[learningConcepts.length - 1].id;
}

export function isExternalLink(href: string): boolean {
  return /^https?:\/\//i.test(href);
}
