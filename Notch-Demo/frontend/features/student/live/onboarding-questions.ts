import type { OnboardingAnswers, OnboardingDraft } from "@/services/api-types";

export type AnswerKey = keyof OnboardingAnswers;
type Choice = { value: string; label: string };
export type Question = { key: AnswerKey; prompt: string; multi?: boolean; note?: string; choices: Choice[] };
type Step = { title: string; description: string; questions: Question[] };
const option = (value: string, label: string): Choice => ({ value, label });
export const steps: Step[] = [
  { title: "Language background", description: "Help us communicate with you in a way that feels comfortable.", questions: [
    { key: "interface_language", prompt: "Which language should the app use?", choices: [option("english", "English"), option("arabic", "العربية (Arabic)")] },
    { key: "learning_language", prompt: "Which language do you prefer for explanations?", note: "Egyptian Arabic is used for explanations, hints and the tutor. Graded questions stay in their approved Arabic or English.", choices: [option("english", "English"), option("arabic_technical", "Arabic with English technical terms"), option("egyptian_arabic", "Egyptian Arabic (عامية مصرية)"), option("mixed", "A mix of both")] },
    { key: "practice_language", prompt: "Which language do you prefer when practicing questions?", choices: [option("english", "English"), option("arabic_technical", "Arabic with English technical terms"), option("choose_during_practice", "Let me choose during practice")] },
  ] },
  { title: "Learning preferences", description: "Tell us how you prefer to explore new concepts.", questions: [
    { key: "presentations", prompt: "What helps you understand a new concept?", multi: true, choices: [option("step_by_step", "Step-by-step explanations"), option("worked_examples", "Worked examples"), option("visual_explanations", "Visual explanations"), option("interactive_activities", "Interactive activities and simulations"), option("short_summaries", "Short summaries"), option("automatic", "Let NOTCH decide")] },
    { key: "explanation_detail", prompt: "How detailed do you prefer your explanations?", choices: [option("short", "Short and direct"), option("balanced", "Balanced"), option("detailed", "Detailed"), option("depends", "Depends on the concept")] },
  ] },
  { title: "Activities and guidance", description: "Tell us what you like to do while learning and how much direction you want.", questions: [
    { key: "activities", prompt: "Which learning activities do you enjoy?", multi: true, choices: [option("practice_questions", "Practice questions"), option("interactive_labs", "Interactive labs"), option("tutor_conversation", "Talking it through with the tutor"), option("visual_canvas", "Visual diagrams and whiteboards"), option("review_summaries", "Reviewing summaries"), option("automatic", "Let NOTCH decide")] },
    { key: "guidance", prompt: "How much should NOTCH guide your next steps?", choices: [option("recommended", "Recommend what to do next"), option("balanced", "Suggest, and let me choose"), option("independent", "Let me explore on my own")] },
  ] },
  { title: "Academic goals", description: "Help us understand what you want to achieve.", questions: [
    { key: "learning_goals", prompt: "What are your main learning goals?", multi: true, choices: [option("deep_understanding", "Understand course concepts deeply"), option("academic_performance", "Improve my academic performance"), option("exam_preparation", "Prepare for exams"), option("foundations", "Strengthen my foundational knowledge"), option("practical_application", "Apply knowledge to practical problems")] },
  ] },
  { title: "Study habits", description: "Help us recommend activities that fit your routine.", questions: [
    { key: "session_duration", prompt: "How much time do you usually spend in one study session?", choices: [option("under_15", "Less than 15 minutes"), option("15_30", "15–30 minutes"), option("30_60", "30–60 minutes"), option("over_60", "More than 60 minutes"), option("varies", "It varies")] },
    { key: "study_organization", prompt: "How do you usually organize your studying?", choices: [option("regularly", "Study regularly throughout the week"), option("after_lectures", "Study after lectures"), option("before_exams", "Study mainly before exams"), option("free_time", "Study whenever I have free time"), option("no_fixed_routine", "I don't have a fixed routine")] },
  ] },
];

export const allQuestions = steps.flatMap(step => step.questions);

export function isSelected(value: unknown, choice: string): boolean {
  return Array.isArray(value) ? value.includes(choice) : value === choice;
}

function withoutSkip(draft: OnboardingDraft, key: AnswerKey): OnboardingDraft {
  const { skipped: previous, ...rest } = draft;
  const skipped = (previous ?? []).filter(item => item !== key);
  return skipped.length ? { ...rest, skipped } : rest;
}

/** The draft after choosing `value`: "Let NOTCH decide" stands alone in a multi-select answer. */
export function chooseAnswer(previous: OnboardingDraft, question: Question, value: string): OnboardingDraft {
  const currentValue = previous[question.key];
  let next: OnboardingDraft[AnswerKey];
  if (question.multi) {
    const selected = Array.isArray(currentValue) ? currentValue as string[] : [];
    next = (value === "automatic" ? (selected.includes(value) ? [] : [value])
      : selected.includes("automatic") ? [value]
        : selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]) as OnboardingDraft["presentations"];
  } else next = value as never;
  return { ...withoutSkip(previous, question.key), [question.key]: next };
}

/** True when the question has an answer (a multi-select needs at least one choice). */
export function hasAnswer(draft: OnboardingDraft, question: Question): boolean {
  const value = draft[question.key];
  return question.multi ? Array.isArray(value) && value.length > 0 : typeof value === "string" && value.length > 0;
}

/** True when every answer of these questions is present. */
export function answered(draft: OnboardingDraft, questions: Question[]) {
  return questions.every(question => hasAnswer(draft, question));
}

/** Mark every unanswered question as skipped (D-LS2: a missing answer means NOTCH decides). */
export function skipUnanswered(draft: OnboardingDraft, questions: Question[]): OnboardingDraft {
  const next: OnboardingDraft = { ...draft };
  const skipped = [...(draft.skipped ?? [])];
  for (const question of questions) {
    if (hasAnswer(draft, question)) continue;
    delete next[question.key];
    if (!skipped.includes(question.key)) skipped.push(question.key);
  }
  if (skipped.length) next.skipped = skipped;
  return next;
}

/** Reset one question to automatic: its answer is removed and it is marked as skipped. */
export function resetAnswer(draft: OnboardingDraft, question: Question): OnboardingDraft {
  const next: OnboardingDraft = { ...draft };
  delete next[question.key];
  return skipUnanswered(next, [question]);
}

/** True when the student has neither answered nor skipped one of these questions. */
export function unseen(draft: OnboardingDraft, questions: Question[]) {
  return questions.some(question => !hasAnswer(draft, question) && !(draft.skipped ?? []).includes(question.key));
}
