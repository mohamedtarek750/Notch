import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionEntry, sessionNodes, sortCourses, type StudentCourseCard } from "@/features/student/portal/course-data";
import { buildLearningSteps } from "@/features/student/portal/learning/learning-steps";
import { previewStructure, previewTerm } from "@/services/student-course-preview";
const card = (id: string, total: number, mastered: number): StudentCourseCard => ({ id, code: id, title: { en: id, ar: id }, term: previewTerm, instructors: [], published_sessions: 0, recent_session: null, resume: null, summary: { mastery: { value: null, assessed_concepts: 0 }, coverage: { total, assessed: 0, ratio: null }, mastered_concepts: mastered } });
test("course sorting is deterministic, immutable, and puts unavailable progress last", () => {
  const rows = [card("Z", 0, 0), card("B", 4, 2), card("A", 4, 2)];
  assert.deepEqual(sortCourses(rows, "progress").map(c => c.id), ["A", "B", "Z"]);
  assert.deepEqual(sortCourses(rows, "recent").map(c => c.id), ["A", "B", "Z"]);
  assert.equal(rows[0].id, "Z");
});
test("session navigation validates objective membership and deduplicates shared concepts", () => {
  const session = previewStructure.lectures[0];
  assert.equal(sessionEntry(session, "arguments"), "arguments");
  assert.equal(sessionEntry(session, "removed-objective"), "variables");
  const duplicated = { ...session, concepts: [...session.concepts, ...session.concepts] };
  assert.equal(sessionNodes(duplicated).length, 3);
  assert.equal(sessionNodes(session).filter(c => c.evidence_band === "not_assessed").length, 1);
  assert.equal(previewStructure.lectures[1].session_type, "lab");
});
test("learning roadmap separates explanation and checks without marking navigation as mastery", () => {
  const parent = previewStructure.lectures[0].concepts.find(concept => concept.concept_id === "functions")!;
  const steps = buildLearningSteps([{ key: "lecture-functions:functions", node: parent }]);
  assert.deepEqual(steps.map(step => [step.concept.concept_id, step.phase, step.wholeConcept]), [
    ["functions", "explanation", false],
    ["arguments", "explanation", false],
    ["arguments", "understanding-check", false],
    ["functions", "understanding-check", true],
  ]);
  assert.equal(steps[1].via, "functions");
  assert.equal(new Set(steps.map(step => step.key)).size, steps.length);
  const leaf = previewStructure.lectures[0].concepts.find(concept => concept.concept_id === "variables")!;
  assert.deepEqual(buildLearningSteps([{ key: "lecture-functions:variables", node: leaf }]).map(step => step.phase), ["explanation", "understanding-check"]);
  const repeated = buildLearningSteps([
    { key: "lecture-functions:functions", node: parent },
    { key: "lab-functions:functions", node: parent },
  ]);
  assert.equal(new Set(repeated.map(step => step.key)).size, repeated.length);
});
