import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLearningSteps, foundationConcepts, learningGroups, teachingHref } from "@/features/student/portal/learning/learning-steps";
import type { LearningStructure, StructureNode } from "@/services/api-types";

const label = { en: "x", ar: "س" };
const node = (id: string, scope: StructureNode["scope"], taught_in?: StructureNode["taught_in"]): StructureNode => ({
  concept_id: id, objective_id: `c:${id}`, label, p_mastery: 0.2, n_evidence: 0, evidence_band: "not_assessed", state: "available",
  scope, prerequisite_ids: [], sub_concepts: [], ...(taught_in ? { taught_in } : {}),
});
const neuralNetworks = { course_id: "NN 1", title: { en: "Neural Networks", ar: "الشبكات العصبية" } };
const structure: LearningStructure = {
  release_id: "r",
  lectures: [{ key: "L1", title: "Lecture 1", session_type: "lecture", concepts: [node("A", "course")] }],
  unassigned: [node("B", "course"), node("neuron", "foundation", neuralNetworks), node("ai", "foundation")],
};

test("foundation concepts are not learning steps; other concepts without a lecture still are", () => {
  const steps = buildLearningSteps(learningGroups(structure));
  assert.deepEqual([...new Set(steps.map(step => step.concept.concept_id))], ["A", "B"]);
  assert.deepEqual(learningGroups(structure, "L1").map(group => group.node.concept_id), ["A"]);
});

test("foundation concepts are listed apart, linked to the enrolled course that teaches them", () => {
  const [neuron, ai] = foundationConcepts(structure);
  assert.deepEqual([neuron.concept_id, ai.concept_id], ["neuron", "ai"]);
  assert.equal(teachingHref(neuron), "/student/courses/NN%201/progress?concept=neuron");
  assert.equal(teachingHref(ai), null);
});
