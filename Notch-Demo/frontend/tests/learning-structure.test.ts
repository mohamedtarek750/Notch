import { test } from "node:test";
import assert from "node:assert/strict";
import { distinctConcepts, structureProgress } from "@/features/student/portal/learning/structure";
import type { LearningStructure, StructureNode, SubConcept } from "@/services/api-types";

const label = { en: "x", ar: "س" };
const state = (id: string, done: boolean) => ({ concept_id: id, objective_id: `c:${id}`, label, p_mastery: done ? 0.95 : 0.2, n_evidence: done ? 3 : 0, evidence_band: done ? "mastered" as const : "not_assessed" as const, state: done ? "completed" as const : "available" as const });
const sub = (id: string, parent: string, done: boolean, parents = [parent]): SubConcept => ({ ...state(id, done), parent_id: parent, depth: 1, parent_ids: parents, shared: parents.length > 1 });
const top = (id: string, subs: SubConcept[]): StructureNode => ({ ...state(id, false), scope: "course", prerequisite_ids: [], sub_concepts: subs });

test("a shared sub-concept counts once in course progress", () => {
  const structure: LearningStructure = {
    release_id: "r",
    lectures: [
      { key: "L1", title: "Lecture 1", session_type: "lecture", concepts: [top("T", [sub("S", "T", true, ["T", "U"])])] },
      { key: "L2", title: "Lab 1", session_type: "lab", concepts: [top("U", [sub("S", "U", true, ["T", "U"])])] },
    ],
    unassigned: [],
  };
  assert.deepEqual(structureProgress(structure), { done: 1, total: 3 });
});

test("distinct concepts keep the first occurrence in order", () => {
  assert.deepEqual(distinctConcepts([{ concept_id: "a" }, { concept_id: "b" }, { concept_id: "a" }]).map(n => n.concept_id), ["a", "b"]);
});
