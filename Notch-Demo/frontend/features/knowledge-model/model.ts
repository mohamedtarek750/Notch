import { RELATION_STYLES, type RelationStyle } from "./relations";
import { LEVELS, type HierarchyNode, type KnowledgeModel, type Level, type Relationship } from "./types";

/* ------------------------------------------------------------------ index */

export type ModelIndex = {
  model: KnowledgeModel;
  byId: Map<string, HierarchyNode>;
  children: Map<string, HierarchyNode[]>;
  /** Relationships touching each concept id. */
  links: Map<string, Relationship[]>;
};

export function indexModel(model: KnowledgeModel): ModelIndex {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const children = new Map<string, HierarchyNode[]>();
  for (const n of model.nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  for (const list of children.values()) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const links = new Map<string, Relationship[]>();
  for (const r of model.relationships) {
    if (!byId.has(r.from) || !byId.has(r.to)) continue;
    for (const id of [r.from, r.to]) {
      const list = links.get(id) ?? [];
      list.push(r);
      links.set(id, list);
    }
  }
  return { model, byId, children, links };
}

export const levelIndex = (level: Level) => LEVELS.indexOf(level);

/** The path from the root down to `id`, inclusive. */
export function trailTo(idx: ModelIndex, id: string): HierarchyNode[] {
  const out: HierarchyNode[] = [];
  for (let n = idx.byId.get(id); n; n = n.parentId ? idx.byId.get(n.parentId) : undefined) out.unshift(n);
  return out;
}

export function ancestorAt(idx: ModelIndex, id: string, level: Level): HierarchyNode | undefined {
  return trailTo(idx, id).find((n) => n.level === level);
}

export function childrenOf(idx: ModelIndex, id: string): HierarchyNode[] {
  return idx.children.get(id) ?? [];
}

export function descendants(idx: ModelIndex, id: string): HierarchyNode[] {
  const out: HierarchyNode[] = [];
  const walk = (pid: string) => {
    for (const c of childrenOf(idx, pid)) {
      out.push(c);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

export function conceptsUnder(idx: ModelIndex, id: string): HierarchyNode[] {
  const n = idx.byId.get(id);
  if (n?.level === "concept") return [n];
  return descendants(idx, id).filter((d) => d.level === "concept");
}

/* ------------------------------------------------------------------- view */

export const referenceId = (nodeId: string) => `ref:${nodeId}`;

export type ViewNode = {
  /** Unique within the view; a reference node gets `ref:<nodeId>`. */
  id: string;
  /** The hierarchy item this view node shows. A reference points at the same item. */
  nodeId: string;
  level: Level;
  /** Parent view node id inside this view (null for top-level and references). */
  parentId: string | null;
  reference: boolean;
  expandable: boolean;
  expanded: boolean;
};

export type ViewLink = {
  id: string;
  type: string;
  source: string;
  target: string;
  directed: boolean;
  /** True when one end is a reference node (outside the current scope). */
  reference: boolean;
  /** How many concept relationships this link stands for. */
  count: number;
  relationIds: string[];
};

export type ViewTreeEdge = { id: string; source: string; target: string };

export type View = {
  focusId: string;
  nodes: ViewNode[];
  links: ViewLink[];
  tree: ViewTreeEdge[];
};

export type ViewOptions = {
  focusId: string;
  expanded?: ReadonlySet<string>;
  styles?: Record<string, RelationStyle>;
};

/**
 * What to draw for the current focus.
 * - Major, course or lecture focus: the item, its children, and the children of
 *   any expanded item. Concept links are summed up onto the deepest visible item.
 * - Concept focus: the concept and its direct neighbours.
 * A link whose other end lies outside the focus is drawn to a reference node:
 * the same item shown again (at the level of the inside end), never a copy.
 */
export function buildView(idx: ModelIndex, opts: ViewOptions): View {
  const styles = opts.styles ?? RELATION_STYLES;
  const expanded = opts.expanded ?? new Set<string>();
  const focus = idx.byId.get(opts.focusId);
  if (!focus) return { focusId: opts.focusId, nodes: [], links: [], tree: [] };

  const visible = new Map<string, ViewNode>();
  const addNode = (n: HierarchyNode, parentId: string | null) => {
    const kids = childrenOf(idx, n.id);
    const isFocus = n.id === focus.id;
    visible.set(n.id, {
      id: n.id,
      nodeId: n.id,
      level: n.level,
      parentId,
      reference: false,
      expandable: !isFocus && kids.length > 0,
      expanded: !isFocus && kids.length > 0 && expanded.has(n.id),
    });
  };

  let scope: Set<string>;
  let considered: Relationship[];

  if (focus.level === "concept") {
    const lectureId = focus.parentId ?? focus.id;
    scope = new Set([lectureId, ...descendants(idx, lectureId).map((d) => d.id)]);
    considered = (idx.links.get(focus.id) ?? []).filter((r) => styles[r.type]);
    addNode(focus, null);
    for (const r of considered) {
      const other = idx.byId.get(r.from === focus.id ? r.to : r.from)!;
      if (scope.has(other.id) && !visible.has(other.id)) addNode(other, null);
    }
  } else {
    scope = new Set([focus.id, ...descendants(idx, focus.id).map((d) => d.id)]);
    considered = idx.model.relationships.filter((r) => styles[r.type]);
    addNode(focus, null);
    const open = (n: HierarchyNode) => {
      for (const c of childrenOf(idx, n.id)) {
        addNode(c, n.id);
        if (c.level !== "concept" && expanded.has(c.id)) open(c);
      }
    };
    open(focus);
  }

  /** Deepest visible item containing `id` (or itself). */
  const representative = (id: string): ViewNode | undefined => {
    for (const n of trailTo(idx, id).reverse()) {
      const v = visible.get(n.id);
      if (v) return v;
    }
    return undefined;
  };

  const references = new Map<string, ViewNode>();
  const links = new Map<string, ViewLink>();
  const addLink = (r: Relationship, source: string, target: string, reference: boolean) => {
    const style = styles[r.type];
    const [a, b] = style.directed || source < target ? [source, target] : [target, source];
    const key = `${r.type}:${a}->${b}`;
    const existing = links.get(key);
    if (existing) {
      existing.count += 1;
      existing.relationIds.push(r.id);
      return;
    }
    links.set(key, { id: key, type: r.type, source: a, target: b, directed: style.directed, reference, count: 1, relationIds: [r.id] });
  };

  for (const r of considered) {
    if (!idx.byId.has(r.from) || !idx.byId.has(r.to)) continue;
    const fromIn = scope.has(r.from);
    const toIn = scope.has(r.to);
    if (fromIn && toIn) {
      const a = representative(r.from);
      const b = representative(r.to);
      if (a && b && a.id !== b.id) addLink(r, a.id, b.id, false);
      continue;
    }
    if (!fromIn && !toIn) continue;
    const inside = representative(fromIn ? r.from : r.to);
    if (!inside) continue;
    const outsideItem = ancestorAt(idx, fromIn ? r.to : r.from, inside.level);
    if (!outsideItem) continue;
    const refId = referenceId(outsideItem.id);
    if (!references.has(refId)) {
      references.set(refId, {
        id: refId,
        nodeId: outsideItem.id,
        level: outsideItem.level,
        parentId: null,
        reference: true,
        expandable: false,
        expanded: false,
      });
    }
    if (fromIn) addLink(r, inside.id, refId, true);
    else addLink(r, refId, inside.id, true);
  }

  const nodes = [...visible.values(), ...references.values()];
  const tree = [...visible.values()]
    .filter((n) => n.parentId)
    .map((n) => ({ id: `tree:${n.parentId}>${n.id}`, source: n.parentId!, target: n.id }));
  return { focusId: focus.id, nodes, links: [...links.values()], tree };
}

/** The selected node, its links, and the nodes at the other end of those links. */
export function neighbourhood(view: View, viewNodeId: string): { nodes: Set<string>; links: Set<string> } {
  const nodes = new Set([viewNodeId]);
  const links = new Set<string>();
  for (const l of view.links) {
    if (l.source === viewNodeId || l.target === viewNodeId) {
      links.add(l.id);
      nodes.add(l.source);
      nodes.add(l.target);
    }
  }
  for (const t of view.tree) {
    if (t.source === viewNodeId || t.target === viewNodeId) {
      links.add(t.id);
      nodes.add(t.source);
      nodes.add(t.target);
    }
  }
  return { nodes, links };
}

/* ---------------------------------------------------------------- details */

export type RelationGroup = { type: string; incoming: HierarchyNode[]; outgoing: HierarchyNode[] };

const uniqueById = (list: HierarchyNode[]) => [...new Map(list.map((n) => [n.id, n])).values()];

export type ConceptDetails = {
  concept: HierarchyNode;
  lecture?: HierarchyNode;
  course?: HierarchyNode;
  /** One entry per relationship type in the registry, in registry order. */
  relations: RelationGroup[];
};

export function conceptDetails(idx: ModelIndex, id: string, styles: Record<string, RelationStyle> = RELATION_STYLES): ConceptDetails | undefined {
  const concept = idx.byId.get(id);
  if (!concept || concept.level !== "concept") return undefined;
  const rels = idx.links.get(id) ?? [];
  const relations = Object.entries(styles).map(([type, style]) => {
    const ofType = rels.filter((r) => r.type === type);
    if (!style.directed) {
      const others = ofType.map((r) => idx.byId.get(r.from === id ? r.to : r.from)!);
      return { type, incoming: [], outgoing: uniqueById(others) };
    }
    return {
      type,
      incoming: uniqueById(ofType.filter((r) => r.to === id).map((r) => idx.byId.get(r.from)!)),
      outgoing: uniqueById(ofType.filter((r) => r.from === id).map((r) => idx.byId.get(r.to)!)),
    };
  });
  return { concept, lecture: ancestorAt(idx, id, "lecture"), course: ancestorAt(idx, id, "course"), relations };
}

export type ExternalLink = {
  relation: Relationship;
  /** The concept inside the item being described. */
  inside: HierarchyNode;
  /** The concept outside it. */
  outside: HierarchyNode;
  /** "in" when the outside concept is the `from` end. */
  direction: "in" | "out";
};

/** Relationships that cross the boundary of the item `id` (a lecture or course). */
export function externalLinks(idx: ModelIndex, id: string, styles: Record<string, RelationStyle> = RELATION_STYLES): ExternalLink[] {
  const inside = new Set(conceptsUnder(idx, id).map((c) => c.id));
  const out: ExternalLink[] = [];
  for (const r of idx.model.relationships) {
    if (!styles[r.type]) continue;
    const fromIn = inside.has(r.from);
    const toIn = inside.has(r.to);
    if (fromIn === toIn) continue;
    const a = idx.byId.get(r.from);
    const b = idx.byId.get(r.to);
    if (!a || !b) continue;
    out.push(fromIn ? { relation: r, inside: a, outside: b, direction: "out" } : { relation: r, inside: b, outside: a, direction: "in" });
  }
  return out;
}

export type LinkedItem = { node: HierarchyNode; incoming: number; outgoing: number; types: string[] };

function groupExternal(idx: ModelIndex, links: ExternalLink[], level: Level): LinkedItem[] {
  const map = new Map<string, LinkedItem>();
  for (const l of links) {
    const owner = ancestorAt(idx, l.outside.id, level);
    if (!owner) continue;
    const item = map.get(owner.id) ?? { node: owner, incoming: 0, outgoing: 0, types: [] };
    if (l.direction === "in") item.incoming += 1;
    else item.outgoing += 1;
    if (!item.types.includes(l.relation.type)) item.types.push(l.relation.type);
    map.set(owner.id, item);
  }
  return [...map.values()];
}

export type LectureDetails = {
  lecture: HierarchyNode;
  course?: HierarchyNode;
  concepts: HierarchyNode[];
  /** Concepts outside this lecture that its concepts link to or from. */
  references: ExternalLink[];
  /** Other lectures connected to this one. */
  related: LinkedItem[];
};

export function lectureDetails(idx: ModelIndex, id: string, styles: Record<string, RelationStyle> = RELATION_STYLES): LectureDetails | undefined {
  const lecture = idx.byId.get(id);
  if (!lecture || lecture.level !== "lecture") return undefined;
  const references = externalLinks(idx, id, styles);
  return {
    lecture,
    course: ancestorAt(idx, id, "course"),
    concepts: childrenOf(idx, id),
    references,
    related: groupExternal(idx, references, "lecture"),
  };
}

export type CourseDetails = {
  course: HierarchyNode;
  major?: HierarchyNode;
  lectures: HierarchyNode[];
  /** Other courses connected to this one through concept links. */
  crossCourse: LinkedItem[];
};

export function courseDetails(idx: ModelIndex, id: string, styles: Record<string, RelationStyle> = RELATION_STYLES): CourseDetails | undefined {
  const course = idx.byId.get(id);
  if (!course || course.level !== "course") return undefined;
  return {
    course,
    major: ancestorAt(idx, id, "major"),
    lectures: childrenOf(idx, id),
    crossCourse: groupExternal(idx, externalLinks(idx, id, styles), "course"),
  };
}

/** Basic checks a data set must pass before it is drawn. */
export function validateModel(model: KnowledgeModel, styles: Record<string, RelationStyle> = RELATION_STYLES): string[] {
  const problems: string[] = [];
  const byId = new Map<string, HierarchyNode>();
  for (const n of model.nodes) {
    if (byId.has(n.id)) problems.push(`duplicate node id ${n.id}`);
    byId.set(n.id, n);
  }
  const roots = model.nodes.filter((n) => !n.parentId);
  // The top of the map is a major, or a single course that is not placed in a major yet.
  const courseRoot = roots.length === 1 && roots[0].level === "course";
  for (const n of model.nodes) {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    if (n.level === "major") {
      if (n.parentId) problems.push(`major ${n.id} has a parent`);
    } else if (!n.parentId && courseRoot) {
      continue;
    } else if (!parent) problems.push(`${n.id} has no parent`);
    else if (levelIndex(parent.level) !== levelIndex(n.level) - 1) problems.push(`${n.id} is under a ${parent.level}`);
  }
  const ids = new Set<string>();
  for (const r of model.relationships) {
    if (ids.has(r.id)) problems.push(`duplicate relationship id ${r.id}`);
    ids.add(r.id);
    if (!styles[r.type]) problems.push(`unknown relationship type ${r.type}`);
    // Concepts link to concepts; a course prerequisite links two courses.
    const levels = [r.from, r.to].map((end) => byId.get(end)?.level);
    const concepts = levels.every((l) => l === "concept");
    const courses = r.type === "prerequisite" && levels.every((l) => l === "course");
    if (!concepts && !courses) problems.push(`relationship ${r.id} must join two concepts (or two courses for a prerequisite)`);
    if (r.from === r.to) problems.push(`relationship ${r.id} links a concept to itself`);
  }
  return problems;
}
