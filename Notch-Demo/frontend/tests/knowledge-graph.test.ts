import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dirtyCount,
  edgeRows,
  effectiveDecision,
  FIT_VIEW,
  flowEdgeSpecs,
  initialReview,
  layeredLayout,
  neighbourhood,
  NODE_FONT_PX,
  NODE_H,
  NODE_W,
  reviewPayload,
  searchConcepts,
  setConceptRejected,
  setEdgeDecision,
  undecidedCount,
  type ProposalData,
} from "@/features/instructor/approvals/knowledge-graph/model";

const label = (en: string, ar = `ع ${en}`) => ({ en, ar });
const proposal: ProposalData = {
  proposal_id: "p1",
  build_job_id: "b1",
  concepts: [
    { id: "a", label: label("Vectors"), evidence_ids: ["e1"] },
    { id: "b", label: label("Matrices"), evidence_ids: ["e2"] },
    { id: "c", label: label("Gradient descent"), evidence_ids: ["e3", "e4"] },
    { id: "d", label: label("Loss functions"), evidence_ids: [] },
  ],
  edges: [
    { id: "a->b", from_concept: "a", to_concept: "b", kind: "prerequisite", status: "proposed", evidence_ids: ["e1"] },
    { id: "b->c", from_concept: "b", to_concept: "c", kind: "prerequisite", status: "kept", evidence_ids: [] },
    { id: "d->c", from_concept: "d", to_concept: "c", kind: "is_a", status: "dropped", evidence_ids: [] },
  ],
};

test("initial review maps server statuses to decisions", () => {
  const s = initialReview(proposal);
  assert.deepEqual(Object.fromEntries(Object.entries(s.edges).map(([k, v]) => [k, v.decision])), { "a->b": "proposed", "b->c": "accepted", "d->c": "rejected" });
  assert.deepEqual(s.rejectedConcepts, []);
  assert.equal(undecidedCount(proposal, s), 1);
});

test("accept and reject update the complete keep set sent to the server (D42)", () => {
  let s = initialReview(proposal);
  s = setEdgeDecision(s, "a->b", "accepted");
  assert.deepEqual(reviewPayload(proposal, s), {
    proposal_id: "p1",
    accept: [{ from: "a", to: "b", type: "prerequisite" }, { from: "b", to: "c", type: "prerequisite" }],
  });
  s = setEdgeDecision(s, "b->c", "rejected");
  assert.deepEqual(reviewPayload(proposal, s).accept, [{ from: "a", to: "b", type: "prerequisite" }]);
  s = setEdgeDecision(s, "d->c", "accepted", "part_of");
  assert.deepEqual(reviewPayload(proposal, s).accept.map(e => `${e.from}>${e.to}:${e.type}`), ["a>b:prerequisite", "d>c:part_of"]);
  assert.equal(undecidedCount(proposal, s), 0);
});

test("rejecting a concept rejects every edge touching it and sends reject_concepts", () => {
  let s = setEdgeDecision(initialReview(proposal), "a->b", "accepted");
  s = setConceptRejected(s, "b", true);
  assert.equal(effectiveDecision(s, proposal.edges[0]), "rejected");
  assert.equal(effectiveDecision(s, proposal.edges[1]), "rejected");
  assert.equal(effectiveDecision(s, proposal.edges[2]), "rejected");
  const body = reviewPayload(proposal, s);
  assert.deepEqual(body.accept, []);
  assert.deepEqual(body.reject_concepts, ["b"]);
  assert.equal(undecidedCount(proposal, s), 0, "edges of a rejected concept need no decision");
  s = setConceptRejected(s, "b", false);
  assert.equal(effectiveDecision(s, proposal.edges[0]), "accepted", "restoring the concept restores the edge's own decision");
});

test("dirty count tracks unsaved edge and concept changes", () => {
  const start = initialReview(proposal);
  assert.equal(dirtyCount(start, start), 0);
  let s = setEdgeDecision(start, "a->b", "accepted");
  s = setConceptRejected(s, "d", true);
  assert.equal(dirtyCount(start, s), 2);
  s = setEdgeDecision(s, "a->b", "proposed");
  assert.equal(dirtyCount(start, s), 1);
});

test("every drawn edge carries an arrowhead marker; style differs by status and kind", () => {
  const s = setEdgeDecision(initialReview(proposal), "a->b", "rejected");
  const specs = flowEdgeSpecs(proposal.edges.map(e => ({ id: e.id, from: e.from_concept, to: e.to_concept, kind: e.kind, status: effectiveDecision(s, e) })));
  assert.equal(specs.length, 3);
  for (const spec of specs) assert.ok(spec.marker === "arrowclosed" || spec.marker === "arrow", `${spec.id} has a marker`);
  assert.notEqual(specs[0].stroke, specs[1].stroke, "rejected and accepted edges look different");
  const published = flowEdgeSpecs([{ id: "x", from: "a", to: "b", kind: "prerequisite" }, { id: "y", from: "c", to: "b", kind: "part_of" }]);
  assert.notEqual(published[0].dash ?? "", published[1].dash ?? "", "part_of is drawn differently from prerequisite");
  assert.notEqual(published[0].marker, published[1].marker);
});

test("the list view rows hold exactly the same edges and decisions as the graph", () => {
  const s = setEdgeDecision(initialReview(proposal), "a->b", "accepted");
  const rows = edgeRows(proposal, s, "en");
  assert.deepEqual(rows.map(r => [r.id, r.fromLabel, r.toLabel, r.decision]), [
    ["a->b", "Vectors", "Matrices", "accepted"],
    ["b->c", "Matrices", "Gradient descent", "accepted"],
    ["d->c", "Loss functions", "Gradient descent", "rejected"],
  ]);
  assert.equal(edgeRows(proposal, s, "ar")[0].fromLabel, "ع Vectors");
});

test("layered layout puts prerequisites above dependents and mirrors in RTL", () => {
  const edges = proposal.edges.map(e => ({ from: e.from_concept, to: e.to_concept }));
  const ids = proposal.concepts.map(c => c.id);
  const pos = layeredLayout(ids, edges);
  assert.ok(pos.a.y < pos.b.y && pos.b.y < pos.c.y && pos.d.y < pos.c.y);
  const rtl = layeredLayout(ids, edges, { rtl: true });
  for (const id of ids) assert.equal(rtl[id].x + pos[id].x, 0);
});

test("layout terminates on cycles and keeps every node", () => {
  const pos = layeredLayout(["x", "y", "z"], [{ from: "x", to: "y" }, { from: "y", to: "z" }, { from: "z", to: "x" }]);
  assert.deepEqual(Object.keys(pos).sort(), ["x", "y", "z"]);
});

test("225 concepts and 259 links lay out well within budget, with no overlapping positions", () => {
  const n = 225;
  const ids = Array.from({ length: n }, (_, i) => `c${i}`);
  const edges: { from: string; to: string }[] = [];
  for (let i = 1; edges.length < 259; i++) edges.push({ from: `c${(i * 7) % Math.max(1, Math.floor(i / 2))}`, to: `c${i % n}` });
  const started = performance.now();
  const pos = layeredLayout(ids, edges);
  const elapsed = performance.now() - started;
  assert.equal(Object.keys(pos).length, n);
  assert.equal(new Set(Object.values(pos).map(p => `${p.x},${p.y}`)).size, n);
  assert.ok(elapsed < 200, `layout took ${elapsed.toFixed(1)} ms`);
  const xs = Object.values(pos).map(p => p.x);
  const ys = Object.values(pos).map(p => p.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  assert.ok(width / Math.max(height, 1) < 6, "wide layers wrap so the drawing stays readable after fit-view");
});

test("a 19-concept course graph fitted into a desktop canvas keeps labels readable (>= 12px)", () => {
  // Same shape as the CET351 demo proposal: 19 concepts, 23 links, one 2-cycle.
  const links = [[0, 1], [1, 2], [0, 3], [1, 4], [5, 6], [5, 7], [1, 8], [8, 9], [8, 10], [5, 11], [12, 11], [11, 12], [1, 13], [13, 14], [1, 15], [5, 16], [7, 16], [8, 17], [9, 17], [5, 18], [6, 18], [1, 5], [2, 15]];
  const ids = Array.from({ length: 19 }, (_, i) => `k${i}`);
  const pos = layeredLayout(ids, links.map(([a, b]) => ({ from: `k${a}`, to: `k${b}` })));
  const xs = Object.values(pos).map(p => p.x);
  const ys = Object.values(pos).map(p => p.y);
  const boundsW = Math.max(...xs) - Math.min(...xs) + NODE_W;
  const boundsH = Math.max(...ys) - Math.min(...ys) + NODE_H;
  // A 1440x900 desktop gives the canvas about 1000x600 CSS px.
  const zoom = Math.min(1000 / (boundsW * (1 + FIT_VIEW.padding)), 600 / (boundsH * (1 + FIT_VIEW.padding)), FIT_VIEW.maxZoom);
  assert.ok(zoom * NODE_FONT_PX >= 12, `label ${(zoom * NODE_FONT_PX).toFixed(1)}px at zoom ${zoom.toFixed(2)} (bounds ${boundsW}x${boundsH})`);
  assert.ok(zoom * NODE_W > 80, "nodes stay wider than 80px on screen");
});

test("neighbourhood and search", () => {
  const edges = proposal.edges.map(e => ({ from: e.from_concept, to: e.to_concept }));
  assert.deepEqual([...neighbourhood("c", edges)].sort(), ["b", "c", "d"]);
  const nodes = proposal.concepts.map(c => ({ id: c.id, label: c.label }));
  assert.deepEqual(searchConcepts("grad", nodes, "en").map(c => c.id), ["c"]);
  assert.deepEqual(searchConcepts("ع matr", nodes, "ar").map(c => c.id), ["b"]);
  assert.deepEqual(searchConcepts("  ", nodes, "en"), []);
});
