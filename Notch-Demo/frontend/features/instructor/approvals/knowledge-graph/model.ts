import type { Bilingual, EdgeReview, EdgeType, GraphProposal } from "@/services/api-types";

/**
 * Pure model for the instructor knowledge-graph screens (IN4): review state, the review
 * payload (D42: `accept` is the complete keep set), a small layered layout and the edge
 * drawing spec. No graph rules live here: cycles and evidence are validated by the backend.
 */

export type Lang = "en" | "ar";
export type ProposalData = GraphProposal;
export type ProposalEdge = GraphProposal["edges"][number];
export type Decision = "proposed" | "accepted" | "rejected";
export type EdgeChoice = { decision: Decision; type: EdgeType | null };
export type ReviewState = { edges: Record<string, EdgeChoice>; rejectedConcepts: string[] };

export const EDGE_TYPES: EdgeType[] = ["prerequisite", "related", "optional_bridge", "is_a", "part_of", "used_in", "solves"];
const asType = (kind: string): EdgeType | null => (EDGE_TYPES.includes(kind as EdgeType) ? (kind as EdgeType) : null);

export const pickLabel = (label: Partial<Bilingual> | undefined, lang: Lang, fallback: string) =>
  (lang === "ar" ? label?.ar || label?.en : label?.en || label?.ar) || fallback;

// Review state ---------------------------------------------------------------------------------

export function initialReview(proposal: ProposalData): ReviewState {
  const fromStatus: Record<ProposalEdge["status"], Decision> = { proposed: "proposed", kept: "accepted", dropped: "rejected" };
  return {
    edges: Object.fromEntries(proposal.edges.map(e => [e.id, { decision: fromStatus[e.status] ?? "proposed", type: asType(e.kind) }])),
    rejectedConcepts: [],
  };
}

export function setEdgeDecision(state: ReviewState, edgeId: string, decision: Decision, type?: EdgeType): ReviewState {
  const prior = state.edges[edgeId];
  if (!prior) return state;
  return { ...state, edges: { ...state.edges, [edgeId]: { decision, type: type ?? prior.type } } };
}

export function setConceptRejected(state: ReviewState, conceptId: string, rejected: boolean): ReviewState {
  const rest = state.rejectedConcepts.filter(id => id !== conceptId);
  return { ...state, rejectedConcepts: rejected ? [...rest, conceptId] : rest };
}

const touchesRejected = (state: ReviewState, edge: ProposalEdge) =>
  state.rejectedConcepts.includes(edge.from_concept) || state.rejectedConcepts.includes(edge.to_concept);

/** The decision shown for an edge: a rejected concept rejects every edge touching it. */
export function effectiveDecision(state: ReviewState, edge: ProposalEdge): Decision {
  return touchesRejected(state, edge) ? "rejected" : (state.edges[edge.id]?.decision ?? "proposed");
}

export function undecidedCount(proposal: ProposalData, state: ReviewState) {
  return proposal.edges.filter(e => effectiveDecision(state, e) === "proposed").length;
}

/** Number of unsaved changes against the state loaded from the server. */
export function dirtyCount(initial: ReviewState, current: ReviewState) {
  const edgeChanges = Object.keys(current.edges).filter(id => {
    const a = initial.edges[id];
    const b = current.edges[id];
    return !a || a.decision !== b.decision || a.type !== b.type;
  }).length;
  const conceptChanges = new Set([
    ...initial.rejectedConcepts.filter(id => !current.rejectedConcepts.includes(id)),
    ...current.rejectedConcepts.filter(id => !initial.rejectedConcepts.includes(id)),
  ]).size;
  return edgeChanges + conceptChanges;
}

/** POST body for /knowledge/edges/review: the complete keep set plus rejected concepts (D42). */
export function reviewPayload(proposal: ProposalData, state: ReviewState): EdgeReview {
  const accept = proposal.edges
    .filter(e => effectiveDecision(state, e) === "accepted")
    .map(e => {
      const type = state.edges[e.id]?.type;
      return type ? { from: e.from_concept, to: e.to_concept, type } : { from: e.from_concept, to: e.to_concept };
    });
  const body: EdgeReview = { proposal_id: proposal.proposal_id ?? "", accept };
  if (state.rejectedConcepts.length) body.reject_concepts = [...state.rejectedConcepts];
  return body;
}

export type EdgeRow = {
  id: string;
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  kind: string;
  type: EdgeType | null;
  decision: Decision;
  evidenceIds: string[];
};

/** Rows of the accessible list view: the same edges and decisions as the drawing. */
export function edgeRows(proposal: ProposalData, state: ReviewState, lang: Lang): EdgeRow[] {
  const labels = new Map(proposal.concepts.map(c => [c.id, pickLabel(c.label, lang, c.id)]));
  return proposal.edges.map(e => ({
    id: e.id,
    from: e.from_concept,
    to: e.to_concept,
    fromLabel: labels.get(e.from_concept) ?? e.from_concept,
    toLabel: labels.get(e.to_concept) ?? e.to_concept,
    kind: e.kind,
    type: state.edges[e.id]?.type ?? null,
    decision: effectiveDecision(state, e),
    evidenceIds: e.evidence_ids ?? [],
  }));
}

// Drawing --------------------------------------------------------------------------------------

export type DrawEdge = { id: string; from: string; to: string; kind?: string; status?: Decision };
export type EdgeSpec = { id: string; source: string; target: string; marker: "arrowclosed" | "arrow"; stroke: string; dash?: string; opacity: number };

const statusStyle: Record<Decision, Omit<EdgeSpec, "id" | "source" | "target">> = {
  proposed: { marker: "arrowclosed", stroke: "var(--ai)", dash: "6 4", opacity: 1 },
  accepted: { marker: "arrowclosed", stroke: "var(--success)", opacity: 1 },
  rejected: { marker: "arrowclosed", stroke: "var(--danger)", dash: "2 4", opacity: 0.45 },
};
const kindStyle = (kind = "prerequisite"): Omit<EdgeSpec, "id" | "source" | "target"> => {
  switch (kind) {
    case "prerequisite": return { marker: "arrowclosed", stroke: "#315fc1", opacity: 1 };
    case "related": return { marker: "arrow", stroke: "#8c55a3", dash: "5 4", opacity: 1 };
    case "optional_bridge": return { marker: "arrow", stroke: "#ab6a24", dash: "2 5", opacity: 1 };
    case "is_a": return { marker: "arrow", stroke: "#6744a3", dash: "9 3", opacity: 1 };
    case "part_of": return { marker: "arrow", stroke: "#117983", dash: "8 3 2 3", opacity: 1 };
    case "used_in": return { marker: "arrow", stroke: "#2c715a", dash: "5 3", opacity: 1 };
    case "solves": return { marker: "arrow", stroke: "#a34761", opacity: 1 };
    default: return { marker: "arrow", stroke: "#74869f", opacity: 1 };
  }
};

/** Edge look: by review status in the proposal, by relation kind in the published graph. */
export function flowEdgeSpecs(edges: DrawEdge[]): EdgeSpec[] {
  return edges.map(e => ({ id: e.id, source: e.from, target: e.to, ...(e.status ? statusStyle[e.status] : kindStyle(e.kind)) }));
}

export const NODE_W = 194;
export const NODE_H = 68;
/** Keep concept titles readable when the desktop graph is fitted to the canvas. */
export const NODE_FONT_PX = 18;
/** fitView options shared by the initial fit, "Fit to view" and refits after a resize. */
export const FIT_VIEW = { padding: 0.05, maxZoom: 1.25 };
const COL_W = 232;
const ROW_H = 128;
const LAYER_GAP = 0.25; // extra rows of air between prerequisite layers
/** Shape (width / height) of the desktop canvas the row wrapping is tuned for. */
const CANVAS_ASPECT = 1.7;

/** Nodes per row that let the drawing be fitted at the largest zoom into a canvas of this shape. */
function rowLength(layerSizes: number[], aspect: number) {
  const widest = Math.max(1, ...layerSizes);
  let best = widest;
  let bestZoom = 0;
  for (let perRow = 1; perRow <= widest; perRow++) {
    const rows = layerSizes.reduce((n, size) => n + Math.ceil(size / perRow), 0);
    const width = (perRow - 1) * COL_W + NODE_W;
    const height = (rows - 1 + (layerSizes.length - 1) * LAYER_GAP) * ROW_H + NODE_H;
    const zoom = Math.min(aspect / width, 1 / height);
    if (zoom > bestZoom) [best, bestZoom] = [perRow, zoom];
  }
  return best;
}

/**
 * Layered layout: longest-path depth by prerequisite direction (prerequisites above dependents),
 * nodes in a layer spaced evenly and wrapped into rows sized so the drawing matches the canvas shape
 * (so fit-view keeps labels readable), ordered by the mean position of their prerequisites to
 * reduce crossings. Cycles are broken, never fatal.
 */
export function layeredLayout(ids: string[], edges: { from: string; to: string }[], options: { rtl?: boolean } = {}) {
  const known = new Set(ids);
  const preds = new Map<string, string[]>(ids.map(id => [id, []]));
  const succs = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const e of edges) {
    if (e.from === e.to || !known.has(e.from) || !known.has(e.to)) continue;
    preds.get(e.to)!.push(e.from);
    succs.get(e.from)!.push(e.to);
  }
  const indegree = new Map(ids.map(id => [id, preds.get(id)!.length]));
  const layer = new Map<string, number>();
  const done = new Set<string>();
  const queue = ids.filter(id => indegree.get(id) === 0);
  while (done.size < ids.length) {
    if (!queue.length) {
      // Cycle: release the waiting node with the fewest unresolved prerequisites.
      const next = ids.filter(id => !done.has(id)).sort((a, b) => indegree.get(a)! - indegree.get(b)!)[0];
      queue.push(next);
    }
    const id = queue.shift()!;
    if (done.has(id)) continue;
    done.add(id);
    const depth = Math.max(-1, ...preds.get(id)!.filter(p => done.has(p)).map(p => layer.get(p)!)) + 1;
    layer.set(id, depth);
    for (const s of succs.get(id)!) {
      indegree.set(s, indegree.get(s)! - 1);
      if (indegree.get(s) === 0 && !done.has(s)) queue.push(s);
    }
  }

  const byLayer: string[][] = [];
  ids.forEach(id => (byLayer[layer.get(id)!] ??= []).push(id));
  const perRow = rowLength(byLayer.filter(Boolean).map(m => m.length), CANVAS_ASPECT);
  const slot = new Map<string, number>();
  const pos: Record<string, { x: number; y: number }> = {};
  let row = 0;
  for (const members of byLayer) {
    if (!members) continue;
    const key = (id: string) => {
      const placed = preds.get(id)!.filter(p => slot.has(p)).map(p => slot.get(p)!);
      return placed.length ? placed.reduce((a, b) => a + b, 0) / placed.length : Number.POSITIVE_INFINITY;
    };
    const ordered = members.map((id, i) => ({ id, i, k: key(id) })).sort((a, b) => a.k - b.k || a.i - b.i).map(m => m.id);
    for (let start = 0; start < ordered.length; start += perRow) {
      const chunk = ordered.slice(start, start + perRow);
      chunk.forEach((id, i) => {
        const x = (i - (chunk.length - 1) / 2) * COL_W;
        slot.set(id, x);
        pos[id] = { x: options.rtl ? 0 - x : x, y: row * ROW_H };
      });
      row += 1;
    }
    row += LAYER_GAP;
  }
  return pos;
}

/** A concept and its direct neighbours (used to focus large graphs). */
export function neighbourhood(id: string, edges: { from: string; to: string }[]) {
  const set = new Set([id]);
  for (const e of edges) {
    if (e.from === id) set.add(e.to);
    if (e.to === id) set.add(e.from);
  }
  return set;
}

export function searchConcepts<T extends { id: string; label: Partial<Bilingual> }>(query: string, nodes: T[], lang: Lang, limit = 8): T[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  return nodes.filter(n => pickLabel(n.label, lang, n.id).toLocaleLowerCase().includes(q) || n.id.toLocaleLowerCase().includes(q)).slice(0, limit);
}
