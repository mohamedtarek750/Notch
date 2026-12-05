/** Pure roadmap logic: placement, layout, traversal, filters and learning actions. No React here. */
import type {
  ConceptState,
  EvidenceBand,
  LearningReadiness,
  LearningStructure,
  Roadmap,
  RoadmapCourse,
  RoadmapElectiveGroup,
  StructureNode,
  SubConcept,
} from "@/services/api-types";

export type ReadyRoadmap = Extract<Roadmap, { state: "ready" }>;

/** One course where it sits in the curriculum (an elective option sits under its group's slot). */
export type PlacedCourse = {
  id: string;
  course: RoadmapCourse;
  level: number;
  levelLabel: string;
  term: string | null;
  row: string;
  group?: string;
};

export type Row = { key: string; level: number; label: string; term: string | null; courses: PlacedCourse[]; optionsOf?: string };

const rowKey = (level: number, term: string | null) => `L${level}:${term ?? "other"}`;
export const courseNodeId = (code: string) => `course:${code.toUpperCase()}`;
export const optionNodeId = (group: string, code: string) => `option:${group.toUpperCase()}:${code.toUpperCase()}`;

/** Rows in curriculum order: each level's terms, then the level's other items (internships, projects). */
export function curriculumRows(roadmap: ReadyRoadmap): Row[] {
  const rows: Row[] = [];
  for (const level of roadmap.levels) {
    for (const term of level.terms) {
      const key = rowKey(level.level, term.label);
      rows.push({
        key, level: level.level, label: `${level.label} · ${term.label}`, term: term.label,
        courses: term.courses.map(course => ({ id: courseNodeId(course.code), course, level: level.level, levelLabel: level.label, term: term.label, row: key })),
      });
    }
    if (level.courses.length) {
      const key = rowKey(level.level, null);
      rows.push({
        key, level: level.level, label: level.label, term: null,
        courses: level.courses.map(course => ({ id: courseNodeId(course.code), course, level: level.level, levelLabel: level.label, term: null, row: key })),
      });
    }
  }
  return rows;
}

export function groupOf(roadmap: ReadyRoadmap, code: string): RoadmapElectiveGroup | undefined {
  return roadmap.elective_groups.find(group => group.code.toUpperCase() === code.toUpperCase());
}

/** Rows with the options of each expanded elective group inserted right under the group's row. */
export function rowsWithOptions(roadmap: ReadyRoadmap, expanded: ReadonlySet<string>): Row[] {
  const out: Row[] = [];
  for (const row of curriculumRows(roadmap)) {
    out.push(row);
    for (const placed of row.courses) {
      const group = groupOf(roadmap, placed.course.code);
      if (!group || !expanded.has(group.code)) continue;
      out.push({
        key: `${row.key}:options:${group.code}`, level: row.level, label: `${group.title}`, term: row.term, optionsOf: group.code,
        courses: group.options.map(course => ({
          id: optionNodeId(group.code, course.code), course, level: row.level, levelLabel: placed.levelLabel, term: row.term,
          row: `${row.key}:options:${group.code}`, group: group.code,
        })),
      });
    }
  }
  return out;
}

export const NODE_W = 184;
export const NODE_H = 66;
const GAP_X = 20;
const ROW_H = 112;
const BAND_PAD_X = 16;
export const BAND_LABEL_W = 132;

export type Placement = { id: string; x: number; y: number };
export type Band = { key: string; label: string; x: number; y: number; width: number; height: number; options: boolean; current: boolean };

/** Deterministic row layout: one band per row, courses left to right in curriculum order. */
export function layoutRows(rows: Row[], currentRows: ReadonlySet<string> = new Set()) {
  const widest = Math.max(1, ...rows.map(r => r.courses.length));
  const bandWidth = BAND_LABEL_W + BAND_PAD_X * 2 + widest * NODE_W + (widest - 1) * GAP_X;
  const placements: Placement[] = [];
  const bands: Band[] = rows.map((row, index) => {
    const y = index * ROW_H;
    row.courses.forEach((placed, column) => {
      placements.push({ id: placed.id, x: BAND_LABEL_W + BAND_PAD_X + column * (NODE_W + GAP_X), y: y + (ROW_H - 14 - NODE_H) / 2 });
    });
    return { key: row.key, label: row.label, x: 0, y, width: bandWidth, height: ROW_H - 14, options: Boolean(row.optionsOf), current: currentRows.has(row.key) };
  });
  return { placements, bands };
}

/** Rows holding a course the student is enrolled in now (from enrollment records, never from the year). */
export function currentRowKeys(rows: Row[]): Set<string> {
  return new Set(rows.filter(row => row.courses.some(p => p.course.status === "enrolled")).map(row => row.key));
}

export type CourseEdge = { id: string; from: string; to: string };

/** Official prerequisite edges between courses of this curriculum: prerequisite → course that requires it. */
export function courseEdges(rows: Row[]): { edges: CourseEdge[]; outside: Map<string, string[]> } {
  const idOfCode = new Map<string, string>();
  for (const row of rows) for (const placed of row.courses) if (!placed.group) idOfCode.set(placed.course.code.toUpperCase(), placed.id);
  for (const row of rows) for (const placed of row.courses) if (placed.group && !idOfCode.has(placed.course.code.toUpperCase())) idOfCode.set(placed.course.code.toUpperCase(), placed.id);
  const edges: CourseEdge[] = [];
  const outside = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    for (const placed of row.courses) {
      for (const code of placed.course.prerequisites) {
        const from = idOfCode.get(code.trim().toUpperCase());
        if (!from) {
          outside.set(placed.id, [...(outside.get(placed.id) ?? []), code]);
          continue;
        }
        const id = `${from}->${placed.id}`;
        if (from === placed.id || seen.has(id)) continue;
        seen.add(id);
        edges.push({ id, from, to: placed.id });
      }
    }
  }
  return { edges, outside };
}

/** Everything reachable from `start` along `next`, without `start`. Safe on cycles and unknown ids. */
export function reach(start: string, next: (id: string) => readonly string[]): Set<string> {
  const seen = new Set<string>([start]);
  const stack = [start];
  while (stack.length) {
    for (const n of next(stack.pop()!)) {
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  seen.delete(start);
  return seen;
}

export type Focus = "direct" | "chain";

/** Nodes and edges to emphasise for a selection; everything else is dimmed but stays visible. */
export function highlight(edges: readonly { id: string; from: string; to: string }[], selected: string | null, focus: Focus) {
  if (!selected) return null;
  const into = new Map<string, string[]>();
  const outOf = new Map<string, string[]>();
  for (const e of edges) {
    into.set(e.to, [...(into.get(e.to) ?? []), e.from]);
    outOf.set(e.from, [...(outOf.get(e.from) ?? []), e.to]);
  }
  const before = focus === "chain" ? reach(selected, id => into.get(id) ?? []) : new Set(into.get(selected) ?? []);
  const after = focus === "chain" ? reach(selected, id => outOf.get(id) ?? []) : new Set(outOf.get(selected) ?? []);
  const nodes = new Set<string>([selected, ...before, ...after]);
  const edgeIds = new Set(edges.filter(e => nodes.has(e.from) && nodes.has(e.to) && (
    (before.has(e.from) || e.from === selected) && (before.has(e.to) || e.to === selected) ||
    (after.has(e.to) || e.to === selected) && (after.has(e.from) || e.from === selected)
  )).map(e => e.id));
  return { nodes, edges: edgeIds, prerequisites: before, dependents: after };
}

export type StatusFilter = "all" | "enrolled" | "completed" | "not_enrolled";

export function matchesFilters(placed: PlacedCourse, filters: { level: number | "all"; status: StatusFilter; query: string }) {
  if (filters.level !== "all" && placed.level !== filters.level) return false;
  if (filters.status !== "all" && placed.course.status !== filters.status) return false;
  const query = filters.query.trim().toLowerCase();
  return !query || `${placed.course.code} ${placed.course.title}`.toLowerCase().includes(query);
}

/* ---------------- Knowledge Model drill-down (published structure only) ---------------- */

export type KnowledgeNode = {
  id: string;
  kind: "lecture" | "concept" | "foundation" | "outside" | "sub_concept";
  label: { ar: string; en: string };
  state?: ConceptState & { state?: string };
  counts?: { mastered: number; total: number; notAssessed: number };
  lectureKey?: string;
  sessionType?: string;
};
export type RelationKind = "prerequisite" | "related" | "hierarchy" | "supporting" | "sequence";
export type KnowledgeEdge = { id: string; from: string; to: string; kind: RelationKind };
export type KnowledgeGraph = { nodes: KnowledgeNode[]; edges: KnowledgeEdge[] };
export type GraphEdgeSource = { from: string; to: string; type?: string }[];

const conceptsOf = (structure: LearningStructure) => [
  ...structure.lectures.flatMap(l => l.concepts.map(c => ({ concept: c, lecture: l.key }))),
  ...structure.unassigned.map(c => ({ concept: c, lecture: "" })),
];

export function bandCounts(concepts: readonly ConceptState[]) {
  return {
    mastered: concepts.filter(c => c.evidence_band === "mastered").length,
    total: concepts.length,
    notAssessed: concepts.filter(c => c.evidence_band === "not_assessed" || c.evidence_band === "insufficient_evidence").length,
  };
}

/** Distinct sub-concepts of a course, each counted once even when shared by several parents. */
export function uniqueSubConcepts(structure: LearningStructure): SubConcept[] {
  const byId = new Map<string, SubConcept>();
  for (const { concept } of conceptsOf(structure)) for (const sub of concept.sub_concepts) if (!byId.has(sub.concept_id)) byId.set(sub.concept_id, sub);
  return [...byId.values()];
}

/** Course level: lectures in order. A lecture links to a later one when one of its concepts is a prerequisite there. */
export function courseKnowledge(structure: LearningStructure): KnowledgeGraph {
  const lectureOf = new Map(conceptsOf(structure).map(({ concept, lecture }) => [concept.concept_id, lecture]));
  const nodes: KnowledgeNode[] = structure.lectures.map(l => ({
    id: `lecture:${l.key}`, kind: "lecture", label: { ar: l.title, en: l.title }, lectureKey: l.key, sessionType: l.session_type, counts: bandCounts(l.concepts),
  }));
  const edges = new Map<string, KnowledgeEdge>();
  for (const lecture of structure.lectures) {
    for (const concept of lecture.concepts) {
      for (const prerequisite of concept.prerequisite_ids) {
        const from = lectureOf.get(prerequisite);
        if (!from || from === lecture.key) continue;
        const id = `lecture:${from}->lecture:${lecture.key}`;
        edges.set(id, { id, from: `lecture:${from}`, to: `lecture:${lecture.key}`, kind: "prerequisite" });
      }
    }
  }
  return { nodes, edges: [...edges.values()] };
}

function semanticKind(type?: string): RelationKind | null {
  if (!type || type === "prerequisite") return null;
  if (type === "is_a" || type === "part_of") return "hierarchy";
  return "related";
}

/** Lecture level: its concepts, plus prerequisites taught elsewhere or as course foundations. */
export function lectureKnowledge(structure: LearningStructure, lectureKey: string, graphEdges: GraphEdgeSource = []): KnowledgeGraph {
  const all = new Map(conceptsOf(structure).map(({ concept, lecture }) => [concept.concept_id, { concept, lecture }]));
  const lecture = structure.lectures.find(l => l.key === lectureKey);
  if (!lecture) return { nodes: [], edges: [] };
  const inside = new Set(lecture.concepts.map(c => c.concept_id));
  const nodes = new Map<string, KnowledgeNode>();
  for (const concept of lecture.concepts) nodes.set(concept.concept_id, conceptNode(concept, concept.scope === "foundation" ? "foundation" : "concept"));
  const edges: KnowledgeEdge[] = [];
  for (const concept of lecture.concepts) {
    for (const prerequisite of concept.prerequisite_ids) {
      const found = all.get(prerequisite);
      if (!found) continue;
      if (!nodes.has(prerequisite)) {
        nodes.set(prerequisite, conceptNode(found.concept, found.concept.scope === "foundation" ? "foundation" : "outside", found.lecture));
      }
      edges.push({ id: `${prerequisite}->${concept.concept_id}`, from: prerequisite, to: concept.concept_id, kind: nodes.get(prerequisite)!.kind === "foundation" && !inside.has(prerequisite) ? "supporting" : "prerequisite" });
    }
  }
  for (const edge of graphEdges) {
    const kind = semanticKind(edge.type);
    if (kind && inside.has(edge.from) && inside.has(edge.to)) edges.push({ id: `${edge.type}:${edge.from}->${edge.to}`, from: edge.from, to: edge.to, kind });
  }
  return { nodes: [...nodes.values()], edges };
}

function conceptNode(concept: StructureNode, kind: KnowledgeNode["kind"], lectureKey?: string): KnowledgeNode {
  return { id: concept.concept_id, kind, label: concept.label, state: concept, lectureKey };
}

/** Concept level: the concept, its direct prerequisites, its sub-concepts and the concepts that build on it. */
export function conceptKnowledge(structure: LearningStructure, conceptId: string): KnowledgeGraph {
  const all = new Map(conceptsOf(structure).map(({ concept, lecture }) => [concept.concept_id, { concept, lecture }]));
  const target = all.get(conceptId)?.concept;
  if (!target) return { nodes: [], edges: [] };
  const nodes: KnowledgeNode[] = [conceptNode(target, target.scope === "foundation" ? "foundation" : "concept")];
  const edges: KnowledgeEdge[] = [];
  for (const prerequisite of target.prerequisite_ids) {
    const found = all.get(prerequisite);
    if (!found) continue;
    nodes.push(conceptNode(found.concept, found.concept.scope === "foundation" ? "foundation" : "outside", found.lecture));
    edges.push({ id: `${prerequisite}->${conceptId}`, from: prerequisite, to: conceptId, kind: found.concept.scope === "foundation" ? "supporting" : "prerequisite" });
  }
  for (const sub of target.sub_concepts) {
    const id = `sub:${sub.concept_id}`;
    if (nodes.some(n => n.id === id)) continue;
    nodes.push({ id, kind: "sub_concept", label: sub.label, state: sub });
    edges.push({ id: `${conceptId}=>${id}`, from: conceptId, to: id, kind: "hierarchy" });
  }
  for (const { concept, lecture } of all.values()) {
    if (concept.prerequisite_ids.includes(conceptId) && !nodes.some(n => n.id === concept.concept_id)) {
      nodes.push(conceptNode(concept, concept.scope === "foundation" ? "foundation" : "outside", lecture));
      edges.push({ id: `${conceptId}->${concept.concept_id}`, from: conceptId, to: concept.concept_id, kind: "prerequisite" });
    }
  }
  return { nodes, edges };
}

/** Longest-path layering on prerequisite-like edges; nodes on a cycle keep layer 0 instead of looping. */
export function layered(graph: KnowledgeGraph, width = 200, height = 120): Placement[] {
  const ids = graph.nodes.map(n => n.id);
  const depth = new Map(ids.map(id => [id, 0]));
  const flowing = graph.edges.filter(e => e.kind !== "related" && depth.has(e.from) && depth.has(e.to) && e.from !== e.to);
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of flowing) {
      const next = depth.get(e.from)! + 1;
      if (next > depth.get(e.to)! && next < ids.length) {
        depth.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const byLayer = new Map<number, string[]>();
  for (const id of ids) byLayer.set(depth.get(id)!, [...(byLayer.get(depth.get(id)!) ?? []), id]);
  const widest = Math.max(1, ...[...byLayer.values()].map(l => l.length));
  const out: Placement[] = [];
  for (const [layer, members] of byLayer) {
    const offset = ((widest - members.length) * width) / 2;
    members.forEach((id, i) => out.push({ id, x: offset + i * width, y: layer * height }));
  }
  return out;
}

/* ---------------- Mastery wording and learning actions ---------------- */

export function bandLabel(band: EvidenceBand | undefined): [string, string] {
  switch (band) {
    case "mastered": return ["Mastered", "متقَن"];
    case "developing": return ["Developing", "قيد التطوير"];
    case "insufficient_evidence": return ["Not enough evidence yet", "الأدلة غير كافية بعد"];
    default: return ["Not assessed", "لم يُقيَّم بعد"];
  }
}

/** A percentage only where the evidence band allows it; never 0% for missing evidence. */
export function masteryPercent(state: ConceptState | undefined): number | null {
  if (!state || state.evidence_band === "not_assessed" || state.evidence_band === "insufficient_evidence") return null;
  return Math.round(state.p_mastery * 100);
}

export type GapKind = "confirmed" | "suspected" | "low_mastery" | "insufficient_evidence";

/** Gap labels for prerequisites, taken from the adaptive engine's readiness decision as is. */
export function prerequisiteGaps(readiness: LearningReadiness): Map<string, GapKind> {
  const gaps = new Map<string, GapKind>();
  for (const p of readiness.prerequisites) {
    if (p.warning_level === "significant") gaps.set(p.concept_id, "suspected");
    else if (p.warning_level === "minor") gaps.set(p.concept_id, "low_mastery");
    else if (p.warning_level === "low_confidence") gaps.set(p.concept_id, "insufficient_evidence");
  }
  if (readiness.reason_code === "confirmed_gap" && readiness.remediation_target) gaps.set(readiness.remediation_target.concept_id, "confirmed");
  return gaps;
}

export function gapLabel(kind: GapKind): [string, string] {
  return {
    confirmed: ["Confirmed gap", "فجوة مؤكدة"],
    suspected: ["Suspected gap", "فجوة محتملة"],
    low_mastery: ["Low mastery", "إتقان منخفض"],
    insufficient_evidence: ["Insufficient evidence", "أدلة غير كافية"],
  }[kind] as [string, string];
}

export type LearningAction = { kind: "start" | "continue" | "practice" | "review_prerequisite" | "check_understanding" | "refresh"; objectiveId: string; label: [string, string]; href: string };

const learnHref = (courseId: string, objectiveId: string) => `/student/courses/${encodeURIComponent(courseId)}/progress?objective=${encodeURIComponent(objectiveId)}`;
const practiceHref = (courseId: string, objectiveId: string) => `/student/courses/${encodeURIComponent(courseId)}/practice?objective=${encodeURIComponent(objectiveId)}`;

/** The entry point into the existing learning experience; the decision itself comes from the engine. */
export function learningAction(courseId: string, state: ConceptState, readiness: LearningReadiness | null): LearningAction {
  if (readiness?.recommended_action === "remediate" && readiness.remediation_target) {
    return { kind: "review_prerequisite", objectiveId: readiness.remediation_target.objective_id, label: ["Review prerequisite", "راجع المتطلب السابق"], href: learnHref(courseId, readiness.remediation_target.objective_id) };
  }
  if (readiness?.recommended_action === "diagnostic_first") {
    return { kind: "check_understanding", objectiveId: state.objective_id, label: ["Check understanding", "تحقّق من فهمك"], href: learnHref(courseId, state.objective_id) };
  }
  switch (state.evidence_band) {
    case "mastered": return { kind: "refresh", objectiveId: state.objective_id, label: ["Refresh knowledge", "أنعش معرفتك"], href: practiceHref(courseId, state.objective_id) };
    case "developing": return { kind: "practice", objectiveId: state.objective_id, label: ["Practice concept", "تدرّب على المفهوم"], href: practiceHref(courseId, state.objective_id) };
    case "insufficient_evidence": return { kind: "continue", objectiveId: state.objective_id, label: ["Continue learning", "تابع التعلّم"], href: learnHref(courseId, state.objective_id) };
    default: return { kind: "start", objectiveId: state.objective_id, label: ["Start learning", "ابدأ التعلّم"], href: learnHref(courseId, state.objective_id) };
  }
}

/* ---------------- Breadcrumb trail ---------------- */

export type Level =
  | { kind: "roadmap" }
  | { kind: "course"; code: string; courseId: string; title: string }
  | { kind: "lecture"; code: string; courseId: string; title: string; lectureKey: string; lectureTitle: string }
  | { kind: "concept"; code: string; courseId: string; title: string; lectureKey: string | null; lectureTitle: string | null; conceptId: string; conceptTitle: string };

export function trail(level: Level): Level[] {
  if (level.kind === "roadmap") return [level];
  const course: Level = { kind: "course", code: level.code, courseId: level.courseId, title: level.title };
  if (level.kind === "course") return [{ kind: "roadmap" }, course];
  if (level.kind === "lecture") return [{ kind: "roadmap" }, course, level];
  const lecture: Level[] = level.lectureKey && level.lectureTitle
    ? [{ kind: "lecture", code: level.code, courseId: level.courseId, title: level.title, lectureKey: level.lectureKey, lectureTitle: level.lectureTitle }]
    : [];
  return [{ kind: "roadmap" }, course, ...lecture, level];
}

export const levelKey = (level: Level) =>
  level.kind === "roadmap" ? "roadmap" : level.kind === "course" ? `course:${level.courseId}` : level.kind === "lecture" ? `lecture:${level.courseId}:${level.lectureKey}` : `concept:${level.courseId}:${level.conceptId}`;
