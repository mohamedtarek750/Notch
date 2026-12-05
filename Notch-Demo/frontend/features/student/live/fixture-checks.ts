/** Presentation-only fixture grading. Production evidence belongs to Person 1. */
export const questions = [
  { prompt: "Which cases are actual positives?", choices: ["All cases whose true class is positive", "All cases predicted positive", "Only correct positive predictions"], answer: 0, hint: "Use the true class, before looking at the prediction." },
  { prompt: "Which cases are predicted positives?", choices: ["True positives and false positives", "True positives and false negatives", "False negatives and true negatives"], answer: 0, hint: "Look at the predicted-positive column." },
  { prompt: "If 6 predicted positives are correct and 2 are false alarms, what is precision?", choices: ["6 / 8 = 75%", "6 / 10 = 60%", "2 / 8 = 25%"], answer: 0, hint: "Precision divides correct positive predictions by all positive predictions." },
  { prompt: "If 6 actual positives are detected and 4 are missed, what is recall?", choices: ["6 / 10 = 60%", "6 / 8 = 75%", "4 / 10 = 40%"], answer: 0, hint: "Recall divides detections by all actual positives." },
] as const;

export function fixtureQuestion(phase: number, intermediate: boolean) {
  if (intermediate) return { prompt: "A model detects 6 of 10 actual positives. What does recall measure here?", choices: ["The 6 detected out of 10 actual positives", "The number of false alarms", "The 6 detected out of all predictions"], answer: 0, hint: "Count the actual positives, including missed cases." };
  if (phase >= 4) return { prompt: "For TP = 6, FN = 4 and FP = 2, which pair is correct?", choices: ["Precision 75%, recall 60%", "Precision 60%, recall 75%", "Precision 75%, recall 75%"], answer: 0, hint: "Precision is TP / (TP + FP); recall is TP / (TP + FN)." };
  return questions[Math.max(0, phase)]!;
}

export function evaluateFixtureAnswer(selected: number, answer: number, hinted = false): "correct_independent" | "incorrect_independent" | "assisted" {
  return selected !== answer ? "incorrect_independent" : hinted ? "assisted" : "correct_independent";
}
