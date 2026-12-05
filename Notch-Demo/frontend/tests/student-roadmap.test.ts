import { test } from "node:test";
import assert from "node:assert/strict";
import type { ConceptState, LearningReadiness, LearningStructure, RoadmapCourse, StructureNode } from "@/services/api-types";
import {
  conceptKnowledge, courseEdges, courseKnowledge, courseNodeId, currentRowKeys, highlight, layered, layoutRows, learningAction,
  lectureKnowledge, masteryPercent, matchesFilters, prerequisiteGaps, reach, rowsWithOptions, trail, uniqueSubConcepts,
  type ReadyRoadmap,
} from "@/features/student/roadmap/model";

const course = (code: string, extra: Partial<RoadmapCourse> = {}): RoadmapCourse => ({
  code, title: code, kind: "course", credit_hours: 3, contact_hours: null, workload: null, lecture: null, tutorial: null, lab: null,
  description: null, prerequisites: [], dependents: [], status: "not_enrolled", academic_record: null, course_id: null, knowledge_map: false, ...extra,
});

const roadmap: ReadyRoadmap = {
  state: "ready",
  curriculum: { major_id: "M1", major_name: { ar: "علوم البيانات", en: "Data Science" }, program_title: "DSAI", version: 1, label: "2026" },
  levels: [
    { level: 1, label: "Level 1", terms: [
      { label: "Fall", courses: [course("CET111", { status: "completed" })] },
      { label: "Spring", courses: [course("CET112", { prerequisites: ["CET111"] }), course("HUMUE1", { kind: "elective" })] },
    ], courses: [course("CET191", { kind: "internship" })] },
    { level: 2, label: "Level 2", terms: [
      { label: "Fall", courses: [course("CET211", { prerequisites: ["CET112", "GEN011"], status: "enrolled", course_id: "CA", knowledge_map: true })] },
      { label: "Spring", courses: [course("CET212", { prerequisites: ["CET211", "CET212"] })] },
    ], courses: [] },
  ],
  elective_groups: [{ code: "HUMUE1", title: "University Elective I", select: null, options: [course("HUM141", { kind: "elective_option" }), course("HUM131", { kind: "elective_option" })], chosen: [] }],
};

test("rows follow the curriculum; the current semester comes from enrollment, not from the year", () => {
  const rows = rowsWithOptions(roadmap, new Set());
  assert.deepEqual(rows.map(r => r.label), ["Level 1 · Fall", "Level 1 · Spring", "Level 1", "Level 2 · Fall", "Level 2 · Spring"]);
  assert.deepEqual([...currentRowKeys(rows)], ["L2:Fall"]);
  const { placements, bands } = layoutRows(rows, currentRowKeys(rows));
  assert.equal(placements.length, 6);
  assert.equal(new Set(placements.map(p => `${p.x},${p.y}`)).size, 6, "no two courses overlap");
  assert.deepEqual(bands.filter(b => b.current).map(b => b.key), ["L2:Fall"]);
});

test("expanding an elective group inserts its options under the group's row", () => {
  const rows = rowsWithOptions(roadmap, new Set(["HUMUE1"]));
  assert.equal(rows[2].optionsOf, "HUMUE1");
  assert.deepEqual(rows[2].courses.map(p => p.course.code), ["HUM141", "HUM131"]);
});

test("prerequisite edges point from the prerequisite; outside codes and self-loops are not drawn", () => {
  const { edges, outside } = courseEdges(rowsWithOptions(roadmap, new Set()));
  assert.deepEqual(edges.map(e => e.id).sort(), [
    "course:CET111->course:CET112", "course:CET112->course:CET211", "course:CET211->course:CET212",
  ]);
  assert.deepEqual(outside.get(courseNodeId("CET211")), ["GEN011"]);
});

test("highlighting: direct neighbours or the complete chain, safe on cycles", () => {
  const edges = [{ id: "a-b", from: "a", to: "b" }, { id: "b-c", from: "b", to: "c" }, { id: "c-a", from: "c", to: "a" }, { id: "c-d", from: "c", to: "d" }];
  assert.deepEqual([...reach("a", id => edges.filter(e => e.from === id).map(e => e.to))].sort(), ["b", "c", "d"]);
  const direct = highlight([{ id: "x-y", from: "x", to: "y" }, { id: "y-z", from: "y", to: "z" }, { id: "w-x", from: "w", to: "x" }], "y", "direct")!;
  assert.deepEqual([...direct.nodes].sort(), ["x", "y", "z"]);
  const chain = highlight([{ id: "x-y", from: "x", to: "y" }, { id: "y-z", from: "y", to: "z" }, { id: "w-x", from: "w", to: "x" }], "y", "chain")!;
  assert.deepEqual([...chain.prerequisites].sort(), ["w", "x"]);
  assert.equal(highlight(edges, null, "direct"), null);
});

test("filters by level, enrollment status and search text", () => {
  const rows = rowsWithOptions(roadmap, new Set());
  const all = rows.flatMap(r => r.courses);
  assert.deepEqual(all.filter(p => matchesFilters(p, { level: 2, status: "all", query: "" })).map(p => p.course.code), ["CET211", "CET212"]);
  assert.deepEqual(all.filter(p => matchesFilters(p, { level: "all", status: "enrolled", query: "" })).map(p => p.course.code), ["CET211"]);
  assert.deepEqual(all.filter(p => matchesFilters(p, { level: "all", status: "all", query: "cet19" })).map(p => p.course.code), ["CET191"]);
});

const state = (id: string, band: ConceptState["evidence_band"], p = 0.5, n = 3): ConceptState => ({
  concept_id: id, objective_id: `obj:${id}`, label: { ar: id, en: id }, p_mastery: p, n_evidence: n, evidence_band: band,
});
const node = (id: string, band: ConceptState["evidence_band"], prerequisites: string[] = [], extra: Partial<StructureNode> = {}): StructureNode => ({
  ...state(id, band), state: "available", scope: "course", prerequisite_ids: prerequisites, sub_concepts: [], ...extra,
});
const structure: LearningStructure = {
  release_id: "r1",
  lectures: [
    { key: "L1", title: "Lecture 1", concepts: [node("prob", "mastered"), node("found", "not_assessed", [], { scope: "foundation" })] },
    { key: "L2", title: "Lecture 2", concepts: [node("tree", "developing", ["prob", "found"], {
      sub_concepts: [
        { ...state("gini", "not_assessed", 0, 0), state: "available", shared: true, parent_ids: ["tree", "split"] },
      ],
    }), node("split", "insufficient_evidence", [], { sub_concepts: [{ ...state("gini", "not_assessed", 0, 0), state: "available", shared: true }] })] },
  ],
  unassigned: [],
};

test("knowledge drill-down uses the published structure only", () => {
  const courseMap = courseKnowledge(structure);
  assert.deepEqual(courseMap.nodes.map(n => [n.id, n.counts?.mastered, n.counts?.total]), [["lecture:L1", 1, 2], ["lecture:L2", 0, 2]]);
  assert.deepEqual(courseMap.edges.map(e => e.id), ["lecture:L1->lecture:L2"]);
  const lecture = lectureKnowledge(structure, "L2", [{ from: "tree", to: "split", type: "related" }, { from: "tree", to: "elsewhere", type: "related" }]);
  assert.deepEqual(lecture.nodes.map(n => [n.id, n.kind]), [["tree", "concept"], ["split", "concept"], ["prob", "outside"], ["found", "foundation"]]);
  assert.deepEqual(lecture.edges.map(e => [e.id, e.kind]), [["prob->tree", "prerequisite"], ["found->tree", "supporting"], ["related:tree->split", "related"]]);
  const concept = conceptKnowledge(structure, "tree");
  assert.deepEqual(concept.nodes.map(n => n.id), ["tree", "prob", "found", "sub:gini"]);
  assert.equal(concept.edges.find(e => e.to === "sub:gini")?.kind, "hierarchy");
  assert.equal(uniqueSubConcepts(structure).length, 1, "a shared sub-concept counts once");
  assert.deepEqual(conceptKnowledge(structure, "missing"), { nodes: [], edges: [] });
});

test("layering puts prerequisites above and survives a cycle", () => {
  const at = new Map(layered({ nodes: [{ id: "a", kind: "concept", label: { ar: "a", en: "a" } }, { id: "b", kind: "concept", label: { ar: "b", en: "b" } }],
    edges: [{ id: "1", from: "a", to: "b", kind: "prerequisite" }, { id: "2", from: "b", to: "a", kind: "prerequisite" }] }).map(p => [p.id, p.y]));
  assert.equal(at.size, 2);
  const flat = new Map(layered(conceptKnowledge(structure, "tree")).map(p => [p.id, p.y]));
  assert.ok(flat.get("prob")! < flat.get("tree")! && flat.get("tree")! < flat.get("sub:gini")!);
});

test("missing mastery is never shown as zero", () => {
  assert.equal(masteryPercent(state("x", "not_assessed", 0, 0)), null);
  assert.equal(masteryPercent(state("x", "insufficient_evidence", 0.9, 1)), null);
  assert.equal(masteryPercent(state("x", "developing", 0.456)), 46);
});

const readiness = (over: Partial<LearningReadiness>): LearningReadiness => ({
  target: state("tree", "developing"), prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null,
  reason_code: "prerequisites_strong", reason: "", can_proceed: true, ...over,
});

test("gaps and actions come from the engine's readiness decision", () => {
  const suspected = readiness({
    prerequisites: [{ ...state("prob", "developing", 0.2), depth: 1, via: null, warning_level: "significant" }, { ...state("found", "not_assessed", 0, 0), depth: 1, via: null, warning_level: "low_confidence" }],
    recommended_action: "diagnostic_first", reason_code: "significant_gap",
  });
  assert.deepEqual([...prerequisiteGaps(suspected)], [["prob", "suspected"], ["found", "insufficient_evidence"]]);
  assert.equal(learningAction("CA", state("tree", "developing"), suspected).kind, "check_understanding");
  const confirmed = readiness({ ...suspected, recommended_action: "remediate", reason_code: "confirmed_gap", remediation_target: state("prob", "developing", 0.2) });
  assert.equal(prerequisiteGaps(confirmed).get("prob"), "confirmed");
  const review = learningAction("CA", state("tree", "developing"), confirmed);
  assert.deepEqual([review.kind, review.href], ["review_prerequisite", "/student/courses/CA/progress?objective=obj%3Aprob"]);
  assert.equal(learningAction("CA", state("t", "not_assessed", 0, 0), null).kind, "start");
  assert.equal(learningAction("CA", state("t", "insufficient_evidence"), null).kind, "continue");
  assert.equal(learningAction("CA", state("t", "developing"), readiness({})).kind, "practice");
  assert.equal(learningAction("CA", state("t", "mastered", 0.9), readiness({})).href, "/student/courses/CA/practice?objective=obj%3At");
});

test("breadcrumbs lead back through every level", () => {
  const steps = trail({ kind: "concept", code: "CET211", courseId: "CA", title: "Data Mining", lectureKey: "L2", lectureTitle: "Lecture 2", conceptId: "tree", conceptTitle: "Trees" });
  assert.deepEqual(steps.map(s => s.kind), ["roadmap", "course", "lecture", "concept"]);
  assert.deepEqual(trail({ kind: "concept", code: "C", courseId: "CA", title: "T", lectureKey: null, lectureTitle: null, conceptId: "x", conceptTitle: "X" }).map(s => s.kind), ["roadmap", "course", "concept"]);
});
