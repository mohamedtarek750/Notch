/** D44: explanation style and focus concept for `tutor_answer`. Presentation only; never mastery. */

const PRESENTATION = { short: "short", detailed: "detailed", steps: "step-by-step", example: "worked-example" } as const;

const STYLE = {
  analogy: "explain through an analogy to something familiar, then map it back to the course terms",
  step_by_step: "step-by-step",
  worked_example: "worked-example",
  real_world: "explain through a real-world application of the concept",
  summary: "short summary of the key idea",
} as const;

/** The model's style instruction: an explicit D44 style wins, `default` keeps the learner preference. */
export function tutorStyle(style: string | undefined, presentation: string): string {
  if (style && style in STYLE) return STYLE[style as keyof typeof STYLE];
  return PRESENTATION[presentation as keyof typeof PRESENTATION] ?? PRESENTATION.short;
}

type Graph = { concepts: { id: string; label: { ar: string; en: string } }[] };

/** The concept the student is studying, from the published graph (`c:<id>` or a bare id). */
export function focusConcept(graph: Graph | undefined, objectiveId: string | null | undefined) {
  if (!graph || !objectiveId) return undefined;
  const id = objectiveId.startsWith("c:") ? objectiveId.slice(2) : objectiveId;
  const concept = graph.concepts.find((c) => c.id === id);
  return concept ? { id: concept.id, label: concept.label } : undefined;
}
