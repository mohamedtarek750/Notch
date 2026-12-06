import type { StructureNode, SubConcept } from "@/services/api-types";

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
