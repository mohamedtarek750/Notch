import type { Level } from "./types";

/**
 * A layered tree layout computed from whatever view is passed in.
 * Nothing here knows about the sample: positions come only from the
 * parent/child structure, node sizes and the ordering links among siblings.
 */

export const NODE_HEIGHT: Record<Level, number> = { major: 76, course: 72, lecture: 68, concept: 64 };
export const H_GAP = 44;
export const V_GAP = 92;
/** Space between the tree and the column of reference nodes. */
export const REFERENCE_GAP = 140;

/** Width that fits the label on up to two lines without overlap. */
export function nodeSize(level: Level, label: string, reference = false, expandable = false): { width: number; height: number } {
  const perLine = Math.ceil(label.length / (label.length > 18 ? 2 : 1));
  const base = level === "concept" ? 80 : 92;
  // A reference card also carries the "Reference" tag beside its level name.
  const min = Math.max(level === "concept" ? 156 : 184, reference ? 206 : 0);
  // An expand/collapse button takes 40px of the card.
  const extra = expandable ? 40 : 0;
  const width = Math.round(Math.min(260 + extra, Math.max(min + extra, base + extra + perLine * 8.4)));
  return { width, height: NODE_HEIGHT[level] };
}

export type LayoutNode = { id: string; parentId: string | null; width: number; height: number };
/** Directed sibling links (prerequisite to dependent) used to stack siblings in bands. */
export type LayoutEdge = { source: string; target: string };
export type LayoutReference = { id: string; width: number; height: number; anchors: string[] };
export type Rect = { x: number; y: number; width: number; height: number };

const ROOT = "\u0000root";

/** Longest-path rank of each sibling; edges that would close a cycle are ignored. */
function rankSiblings(ids: string[], edges: LayoutEdge[]): Map<string, number> {
  const set = new Set(ids);
  const incoming = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) if (set.has(e.source) && set.has(e.target) && e.source !== e.target) incoming.get(e.target)!.push(e.source);
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    if (rank.has(id)) return rank.get(id)!;
    if (visiting.has(id)) return -1;
    visiting.add(id);
    let r = 0;
    for (const p of incoming.get(id)!) {
      const pr = visit(p);
      if (pr >= 0) r = Math.max(r, pr + 1);
    }
    visiting.delete(id);
    rank.set(id, r);
    return r;
  };
  ids.forEach(visit);
  return rank;
}

export function layoutView(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  references: LayoutReference[] = [],
  /** Fixed row for some nodes, overriding the order worked out from the links. */
  fixedRanks?: Map<string, number>,
): Map<string, Rect> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, string[]>();
  for (const n of nodes) {
    const p = n.parentId && byId.has(n.parentId) ? n.parentId : ROOT;
    kids.set(p, [...(kids.get(p) ?? []), n.id]);
  }

  type Band = { ids: string[]; width: number; height: number };
  const blocks = new Map<string, { width: number; height: number; bands: Band[] }>();

  const measure = (id: string): { width: number; height: number } => {
    const self = byId.get(id);
    const ownW = self?.width ?? 0;
    const ownH = self?.height ?? 0;
    const children = kids.get(id) ?? [];
    if (!children.length) {
      blocks.set(id, { width: ownW, height: ownH, bands: [] });
      return { width: ownW, height: ownH };
    }
    const sizes = new Map(children.map((c) => [c, measure(c)]));
    const rank = rankSiblings(children, edges);
    if (fixedRanks) for (const c of children) if (fixedRanks.has(c)) rank.set(c, fixedRanks.get(c)!);
    // Close any empty rows.
    const used = [...new Set(children.map((c) => rank.get(c)!))].sort((a, b) => a - b);
    for (const c of children) rank.set(c, used.indexOf(rank.get(c)!));
    const bandCount = Math.max(...children.map((c) => rank.get(c)!)) + 1;
    const bands: Band[] = Array.from({ length: bandCount }, () => ({ ids: [], width: 0, height: 0 }));
    for (const c of children) bands[rank.get(c)!].ids.push(c);
    for (const b of bands) {
      b.width = b.ids.reduce((s, c) => s + sizes.get(c)!.width, 0) + H_GAP * (b.ids.length - 1);
      b.height = Math.max(...b.ids.map((c) => sizes.get(c)!.height));
    }
    const width = Math.max(ownW, ...bands.map((b) => b.width));
    const height = (self ? ownH + V_GAP : 0) + bands.reduce((s, b) => s + b.height, 0) + V_GAP * (bands.length - 1);
    blocks.set(id, { width, height, bands });
    return { width, height };
  };

  const out = new Map<string, Rect>();
  const place = (id: string, x0: number, y0: number) => {
    const block = blocks.get(id)!;
    const self = byId.get(id);
    let y = y0;
    if (self) {
      out.set(id, { x: x0 + (block.width - self.width) / 2, y: y0, width: self.width, height: self.height });
      y += self.height + V_GAP;
    }
    for (const band of block.bands) {
      let x = x0 + (block.width - band.width) / 2;
      for (const c of band.ids) {
        place(c, x, y);
        x += blocks.get(c)!.width + H_GAP;
      }
      y += band.height + V_GAP;
    }
  };

  measure(ROOT);
  place(ROOT, 0, 0);

  if (references.length) {
    let right = 0;
    for (const r of out.values()) right = Math.max(right, r.x + r.width);
    const x = right + REFERENCE_GAP;
    const wanted = references.map((ref) => {
      const anchors = ref.anchors.map((a) => out.get(a)).filter((r): r is Rect => !!r);
      const cy = anchors.length ? anchors.reduce((s, r) => s + r.y + r.height / 2, 0) / anchors.length : 0;
      return { ref, y: cy - ref.height / 2 };
    });
    wanted.sort((a, b) => a.y - b.y || a.ref.id.localeCompare(b.ref.id));
    let floor = -Infinity;
    for (const { ref, y } of wanted) {
      const top = Math.max(y, floor);
      out.set(ref.id, { x, y: top, width: ref.width, height: ref.height });
      floor = top + ref.height + H_GAP / 2;
    }
  }
  return out;
}

/** Mirror positions for right-to-left reading. */
export function mirror(rects: Map<string, Rect>): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const [id, r] of rects) out.set(id, { ...r, x: -r.x - r.width });
  return out;
}

export function overlaps(a: Rect, b: Rect, margin = 0): boolean {
  return a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;
}

/** Positions for a built view, in the given language. */
export function layoutForView(
  idx: { byId: Map<string, { name: { en: string; ar: string } }> },
  view: { focusId: string; nodes: { id: string; nodeId: string; level: Level; parentId: string | null; reference: boolean; expandable?: boolean }[]; links: { source: string; target: string; type: string; reference: boolean }[] },
  lang: "en" | "ar",
  layered: (type: string) => boolean,
): Map<string, Rect> {
  const size = (n: { nodeId: string; level: Level; reference: boolean; expandable?: boolean }) =>
    nodeSize(n.level, idx.byId.get(n.nodeId)?.name[lang] ?? "", n.reference, n.expandable);
  const tree = view.nodes.filter((n) => !n.reference).map((n) => ({ id: n.id, parentId: n.parentId, ...size(n) }));
  const edges = view.links.filter((l) => !l.reference && layered(l.type)).map((l) => ({ source: l.source, target: l.target }));
  const focus = view.nodes.find((n) => n.id === view.focusId);
  if (focus?.level === "concept") {
    // Concept level: prerequisites in the row above, the concept and its
    // other neighbours in the middle, dependents below. References join the rows.
    const ranks = new Map<string, number>([[focus.id, 1]]);
    for (const l of view.links) {
      const other = l.source === focus.id ? l.target : l.target === focus.id ? l.source : undefined;
      if (!other) continue;
      const r = layered(l.type) ? (l.target === focus.id ? 0 : 2) : 1;
      if (!ranks.has(other) || r !== 1) ranks.set(other, r);
    }
    const all = view.nodes.map((n) => ({ id: n.id, parentId: null, ...size(n) }));
    const rects = layoutView(all, [], [], ranks);
    return lang === "ar" ? mirror(rects) : rects;
  }
  const refs = view.nodes
    .filter((n) => n.reference)
    .map((n) => ({
      id: n.id,
      ...size(n),
      anchors: view.links.filter((l) => l.source === n.id || l.target === n.id).map((l) => (l.source === n.id ? l.target : l.source)),
    }));
  const rects = layoutView(tree, edges, refs);
  return lang === "ar" ? mirror(rects) : rects;
}
