/**
 * Data contract for the Knowledge Model view.
 *
 * The hierarchy (what contains what) and the relationships (how concepts depend
 * on each other) are two separate lists, and neither carries any layout. Real
 * course data can replace the sample by producing these two lists.
 */

export type Bilingual = { en: string; ar: string };
export type Lang = "en" | "ar";

export const LEVELS = ["major", "course", "lecture", "concept"] as const;
export type Level = (typeof LEVELS)[number];

/** One item of the hierarchy: a major, a course, a lecture or a concept. */
export type HierarchyNode = {
  id: string;
  level: Level;
  /** The containing item; null only for a major. */
  parentId: string | null;
  name: Bilingual;
  /** A one-line definition. Used for concepts. */
  definition?: Bilingual;
  /** Position among siblings (lecture number and so on). */
  order?: number;
  /** The item's own page (a lecture's slides), when it has one. */
  href?: string;
};

/**
 * A link between two concepts. For a directed type, `from` comes first:
 * a prerequisite link reads "from is a prerequisite of to".
 * `type` is a key of a relation-style registry (see relations.ts).
 */
export type Relationship = {
  id: string;
  type: string;
  from: string;
  to: string;
};

/**
 * A concept that was extracted but is not published yet (being scored or
 * waiting for approval). It is never a node of the map; the view lists it apart.
 */
export type WaitingConcept = {
  id: string;
  name: Bilingual;
  /** The course it was extracted for. */
  courseId: string;
  status: "scoring" | "needs_approval" | "awaiting_publication";
};

export type KnowledgeModel = {
  nodes: HierarchyNode[];
  relationships: Relationship[];
  waiting?: WaitingConcept[];
};
