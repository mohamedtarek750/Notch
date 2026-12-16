import type { ConceptState } from "@/services/api-types";

/**
 * Where a learner stands on a roadmap concept. Only practice evidence the backend graded as "mastered" makes a
 * concept mastered; opening it (the current concept) or having some evidence makes it "learning"; otherwise "new".
 */
export type RoadmapState = "mastered" | "learning" | "new";

export function roadmapState(concept: ConceptState, current: boolean, children: readonly ConceptState[] = []): RoadmapState {
  if (concept.evidence_band === "mastered") return "mastered";
  if (current || concept.n_evidence > 0 || children.some(child => child.n_evidence > 0)) return "learning";
  return "new";
}

export const ROADMAP_STATE: Record<RoadmapState, readonly [string, string]> = {
  mastered: ["Mastered", "متقن"],
  learning: ["In progress", "قيد التعلّم"],
  new: ["Not started", "لم يبدأ بعد"],
};
