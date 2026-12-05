import type { LearningStructure } from "@/services/api-types";

/** Each concept once: a shared sub-concept is listed under every parent but is one concept. */
export function distinctConcepts<T extends { concept_id: string }>(nodes: T[]): T[] {
  const seen = new Set<string>();
  return nodes.filter(node => !seen.has(node.concept_id) && !!seen.add(node.concept_id));
}

/** Counts backend `completed` states (concepts and sub-concepts, each concept once); no thresholds are applied here. */
export function structureProgress(structure: LearningStructure) {
  const nodes = distinctConcepts([...structure.lectures.flatMap(lecture => lecture.concepts), ...structure.unassigned].flatMap(node => [node, ...node.sub_concepts]));
  return { done: nodes.filter(node => node.state === "completed").length, total: nodes.length };
}
