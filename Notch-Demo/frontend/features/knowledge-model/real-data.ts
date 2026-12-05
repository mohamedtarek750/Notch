import type { ConfidenceConcept, GraphRelease, Material } from "@/services/api-types";
import type { Bilingual, HierarchyNode, KnowledgeModel, Relationship, WaitingConcept } from "./types";

/**
 * Builds the Knowledge Model of one real course from what the API already returns:
 * - lectures: the course's uploaded lecture files, already in lecture-number order;
 * - graph: the published release (GET /courses/{id}/graph), or null when nothing is published;
 * - confidence: the extraction status of each concept (GET /courses/{id}/knowledge/confidence).
 *
 * A concept belongs to the first lecture whose page it cites (the backend rule in
 * apps/learning/lectures.py). Only published concepts become nodes; concepts that are
 * still being scored or approved are listed apart, and rejected ones are left out.
 * No definitions are stored for real concepts, so none are set.
 */
export type CourseSource = {
  course: { id: string; title: Bilingual };
  lectures: Material[];
  graph: GraphRelease | null;
  confidence?: ConfidenceConcept[];
  /** The lecture's own page (its slides). */
  lectureHref?: (lecture: Material) => string;
  /** Catalog prerequisites: ids of the courses that come before this one. */
  prerequisites?: string[];
};

type GraphConcept = NonNullable<GraphRelease["concepts"]>[number];

export const majorNodeId = (majorId: string) => `major:${majorId}`;
export const courseNodeId = (courseId: string) => `course:${courseId}`;
export const lectureNodeId = (materialId: string) => `lecture:${materialId}`;
export const outsideNodeId = (courseId: string) => `lecture:${courseId}:outside`;

const WAITING = new Set<WaitingConcept["status"]>(["scoring", "needs_approval", "awaiting_publication"]);

/** Use the other language when one side of a label is empty. */
export function bilingual(label: Partial<Bilingual> | undefined, fallback = ""): Bilingual {
  const en = label?.en?.trim() || label?.ar?.trim() || fallback;
  const ar = label?.ar?.trim() || label?.en?.trim() || fallback;
  return { en, ar };
}

function usable(m: Material) {
  return m.status !== "processing" && m.status !== "failed";
}

/** One course of the model. */
export function courseModel(src: CourseSource): KnowledgeModel {
  return coursesModel([src]);
}

/**
 * Several courses of one major in one model. A concept appears once, in its home course:
 * - a concept a course imported from another loaded course (`imported_from`) lives in that course;
 * - otherwise the first course whose lecture page it cites, else the first course that has it.
 * In any other course it is shown as a reference by the view, never copied.
 * Catalog course prerequisites become prerequisite links between the course nodes.
 */
export function coursesModel(sources: CourseSource[]): KnowledgeModel {
  const nodes: HierarchyNode[] = [];
  /** Lecture page id -> lecture node id, with the course it belongs to. */
  const pageLecture = new Map<string, { courseId: string; lectureId: string }>();
  sources.forEach((src, i) => {
    const courseId = courseNodeId(src.course.id);
    nodes.push({ id: courseId, level: "course", parentId: null, name: src.course.title, order: i });
    src.lectures.filter(usable).forEach((m, k) => {
      const id = lectureNodeId(m.id);
      nodes.push({
        id,
        level: "lecture",
        parentId: courseId,
        name: { en: m.title, ar: m.title },
        order: m.lecture_number ?? 1000 + k,
        ...(src.lectureHref ? { href: src.lectureHref(m) } : {}),
      });
      for (const page of m.pages ?? []) if (!pageLecture.has(page.id)) pageLecture.set(page.id, { courseId: src.course.id, lectureId: id });
    });
  });

  const loaded = new Set(sources.map((s) => s.course.id));
  type Entry = { courseId: string; concept: GraphConcept; order: number; imported?: string };
  const entries = new Map<string, Entry[]>();
  sources.forEach((src, i) => {
    const status = new Map((src.confidence ?? []).map((c) => [c.id, c.status]));
    (src.graph?.concepts ?? []).forEach((c, k) => {
      if (status.get(c.id) === "rejected") return;
      const imported = c.imported_from && c.imported_from !== src.course.id ? c.imported_from : undefined;
      const list = entries.get(c.id) ?? [];
      list.push({ courseId: src.course.id, concept: c, order: i * 100000 + k, imported });
      entries.set(c.id, list);
    });
  });

  const lectureIn = (courseId: string, c: GraphConcept) =>
    (c.evidence_ids ?? []).map((e) => pageLecture.get(e)).find((p) => p?.courseId === courseId)?.lectureId;
  const needsOutside = new Set<string>();
  const placed: HierarchyNode[] = [];
  const outside: HierarchyNode[] = [];
  for (const [id, list] of entries) {
    // Entries imported from a course that is also loaded defer to that course.
    const own = list.filter((e) => !e.imported || !loaded.has(e.imported));
    const pool = own.length ? own : list;
    const home = pool.find((e) => lectureIn(e.courseId, e.concept)) ?? pool[0];
    const lecture = lectureIn(home.courseId, home.concept);
    if (!lecture) needsOutside.add(home.courseId);
    const node: HierarchyNode = { id, level: "concept", parentId: lecture ?? outsideNodeId(home.courseId), name: bilingual(home.concept.label, id), order: home.order };
    (lecture ? placed : outside).push(node);
  }
  for (const src of sources)
    if (needsOutside.has(src.course.id))
      nodes.push({ id: outsideNodeId(src.course.id), level: "lecture", parentId: courseNodeId(src.course.id), name: { en: "Not in a lecture", ar: "خارج المحاضرات" }, order: Number.MAX_SAFE_INTEGER });
  nodes.push(...placed, ...outside);

  const known = new Set(entries.keys());
  const seen = new Set<string>();
  const relationships: Relationship[] = [];
  const add = (type: string, from: string, to: string, id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    relationships.push({ id, type, from, to });
  };
  for (const src of sources)
    for (const e of src.graph?.edges ?? []) {
      if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue;
      const type = e.type || "prerequisite";
      add(type, e.from, e.to, `${type}:${e.from}>${e.to}`);
    }
  for (const src of sources)
    for (const before of src.prerequisites ?? [])
      if (loaded.has(before) && before !== src.course.id)
        add("prerequisite", courseNodeId(before), courseNodeId(src.course.id), `course-prerequisite:${before}>${src.course.id}`);

  const waiting: WaitingConcept[] = sources.flatMap((src) =>
    (src.confidence ?? [])
      .filter((c): c is ConfidenceConcept & { status: WaitingConcept["status"] } => WAITING.has(c.status as WaitingConcept["status"]) && !known.has(c.id))
      .map((c) => ({ id: c.id, name: bilingual(c.label, c.id), courseId: src.course.id, status: c.status })),
  );

  return { nodes, relationships, waiting };
}

/** Lecture files of a material list: no references, duplicates or old versions; by lecture number. */
export function lectureFiles(materials: Material[]): Material[] {
  const originals = new Set(materials.filter((m) => !m.duplicate_of).map((m) => m.id));
  const seen = new Set<string>();
  return materials
    .filter((m) => {
      if (m.role === "umbrella") return false;
      if (m.duplicate_of && originals.has(m.duplicate_of)) return false;
      if (m.current_version === false || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    })
    .sort((a, b) => (a.lecture_number ?? Number.MAX_SAFE_INTEGER) - (b.lecture_number ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title));
}

/** A major from the catalog (GET /catalog/faculties), for the top of the map. */
export type MajorSource = { id: string; name: Bilingual };

/** Finds a course's major in the catalog; undefined when the course is not placed yet. */
export function majorOf(majorId: string | null | undefined, faculties: { majors?: { id: string; name: Bilingual }[] }[]): MajorSource | undefined {
  if (!majorId) return undefined;
  const major = faculties.flatMap((f) => f.majors ?? []).find((m) => m.id === majorId);
  return major ? { id: major.id, name: bilingual(major.name, major.id) } : undefined;
}

/** Puts the model's top-level courses under their major. Without a major the model is unchanged. */
export function placeInMajor(model: KnowledgeModel, major: MajorSource | undefined): KnowledgeModel {
  if (!major) return model;
  const id = majorNodeId(major.id);
  return {
    ...model,
    nodes: [
      { id, level: "major", parentId: null, name: major.name },
      ...model.nodes.map((n) => (n.level === "course" && !n.parentId ? { ...n, parentId: id } : n)),
    ],
  };
}
