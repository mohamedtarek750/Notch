import type { LearningStructure, StructureNode, SubConcept } from "@/services/api-types";

export type LearningStepPhase = "explanation" | "understanding-check";
export type LearningRoadmapGroup = { key: string; node: StructureNode };
export type LearningStep = {
  key: string;
  groupKey: string;
  concept: StructureNode | SubConcept;
  via?: string;
  phase: LearningStepPhase;
  wholeConcept: boolean;
};

export function buildLearningSteps(groups: readonly LearningRoadmapGroup[]): LearningStep[] {
  return groups.flatMap(({ key: groupKey, node }) => {
    const root = `${groupKey}:${node.concept_id}`;
    const steps: LearningStep[] = [{
      key: `${root}:explanation`,
      groupKey,
      concept: node,
      phase: "explanation",
      wholeConcept: false,
    }];
    const children = [...new Map(node.sub_concepts.map(sub => [sub.concept_id, sub])).values()];
    for (const sub of children) {
      const via = node.concept_id;
      const child = `${root}:${via}:${sub.concept_id}`;
      steps.push(
        { key: `${child}:explanation`, groupKey, concept: sub, via, phase: "explanation", wholeConcept: false },
        { key: `${child}:understanding-check`, groupKey, concept: sub, via, phase: "understanding-check", wholeConcept: false },
      );
    }
    steps.push({
      key: `${root}:understanding-check`,
      groupKey,
      concept: node,
      phase: "understanding-check",
      wholeConcept: children.length > 0,
    });
    return steps;
  });
}

/**
 * Roadmap groups: one lecture's concepts, or the whole course (lecture concepts, then concepts without a lecture).
 * Foundation concepts are prerequisites the course assumes or another course teaches, so they are not learning steps.
 */
export function learningGroups(structure: LearningStructure, lectureKey?: string | null): LearningRoadmapGroup[] {
  if (lectureKey) return (structure.lectures.find(item => item.key === lectureKey)?.concepts ?? []).map(node => ({ key: `${lectureKey}:${node.concept_id}`, node }));
  return [
    ...structure.lectures.flatMap(item => item.concepts.map(node => ({ key: `${item.key}:${node.concept_id}`, node }))),
    ...structure.unassigned.filter(node => node.scope !== "foundation").map(node => ({ key: `unassigned:${node.concept_id}`, node })),
  ];
}

/** The course's foundation concepts (prerequisites from outside the course), shown apart from the learning steps. */
export function foundationConcepts(structure: LearningStructure): StructureNode[] {
  return structure.unassigned.filter(node => node.scope === "foundation");
}

/** Where a foundation concept is taught: that course's learning page, opened on the same concept. */
export function teachingHref(node: StructureNode): string | null {
  return node.taught_in ? `/student/courses/${encodeURIComponent(node.taught_in.course_id)}/progress?concept=${encodeURIComponent(node.concept_id)}` : null;
}
