import { V_GAP, type Rect } from "./layout";

/**
 * Line routing for the Knowledge Model. Each line is drawn as a gentle curve
 * when that curve misses every other card; otherwise it is routed through the
 * empty lanes between rows and the channels between cards, so no line passes
 * through a node card.
 */

export type Pt = { x: number; y: number };
export type RouteRequest = { id: string; source: string; target: string };
export type Route = {
  id: string;
  path: string;
  /** Points the line passes through (a curve is sampled). */
  points: Pt[];
  /** Middle of the line, for a count label. */
  mid: Pt;
  /** True when the line misses every card except its two ends. */
  clear: boolean;
};

type Side = "top" | "bottom" | "left" | "right";

const PAD = 8;
const LANE_STEP = 13;
const LANE_MAX = Math.floor(V_GAP / 2) - PAD - 6;

const inflate = (r: Rect, p = PAD): Rect => ({ x: r.x - p, y: r.y - p, width: r.width + 2 * p, height: r.height + 2 * p });

/** Liang–Barsky: does segment a-b touch rectangle r? */
function segmentHits(a: Pt, b: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks: [number, number][] = [
    [-dx, a.x - r.x],
    [dx, r.x + r.width - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.height - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export function polylineHits(points: Pt[], obstacles: Rect[]): number {
  let hits = 0;
  for (const o of obstacles) {
    for (let i = 0; i < points.length - 1; i++) {
      if (segmentHits(points[i], points[i + 1], o)) {
        hits++;
        break;
      }
    }
  }
  return hits;
}

/** Also counts a line that cuts back through its own end cards (beyond the first/last segment). */
function routeHits(points: Pt[], obstacles: Rect[], s: Rect, t: Rect): number {
  let hits = polylineHits(points, obstacles);
  const shrink = (r: Rect): Rect => ({ x: r.x + 2, y: r.y + 2, width: r.width - 4, height: r.height - 4 });
  const ss = shrink(s);
  const ts = shrink(t);
  for (let i = 1; i < points.length - 1; i++) if (segmentHits(points[i], points[i + 1], ss)) { hits++; break; }
  for (let i = 0; i < points.length - 2; i++) if (segmentHits(points[i], points[i + 1], ts)) { hits++; break; }
  return hits;
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

const normal: Record<Side, Pt> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

function curve(a: Pt, sa: Side, b: Pt, sb: Side) {
  const d = Math.max(36, Math.min(140, (Math.abs(b.y - a.y) + Math.abs(b.x - a.x) * 0.25) / 2));
  const c1 = { x: a.x + normal[sa].x * d, y: a.y + normal[sa].y * d };
  const c2 = { x: b.x + normal[sb].x * d, y: b.y + normal[sb].y * d };
  return { path: `M${a.x},${a.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`, points: cubic(a, c1, c2, b) };
}

/** Rounded corners on an orthogonal polyline. */
function rounded(points: Pt[], radius = 16): string {
  const pts = points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1];
    const c = pts[i];
    const n = pts[i + 1];
    const r = Math.min(radius, Math.hypot(c.x - p.x, c.y - p.y) / 2, Math.hypot(n.x - c.x, n.y - c.y) / 2);
    const a = { x: c.x + Math.sign(p.x - c.x) * r, y: c.y + Math.sign(p.y - c.y) * r };
    const b = { x: c.x + Math.sign(n.x - c.x) * r, y: c.y + Math.sign(n.y - c.y) * r };
    d += ` L${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last.x},${last.y}`;
}

function midpoint(points: Pt[]): Pt {
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let half = lens.reduce((s, l) => s + l, 0) / 2;
  for (let i = 0; i < lens.length; i++) {
    if (half <= lens[i] && lens[i] > 0) {
      const t = half / lens[i];
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
    }
    half -= lens[i];
  }
  return points[0];
}

function port(r: Rect, side: Side, offset: number): Pt {
  switch (side) {
    case "top":
      return { x: r.x + r.width / 2 + offset, y: r.y };
    case "bottom":
      return { x: r.x + r.width / 2 + offset, y: r.y + r.height };
    case "left":
      return { x: r.x, y: r.y + r.height / 2 + offset };
    case "right":
      return { x: r.x + r.width, y: r.y + r.height / 2 + offset };
  }
}

type Plan = { req: RouteRequest; s: Rect; t: Rect; ss: Side; ts: Side; obstacles: Rect[] };

function sidesFor(s: Rect, t: Rect, obstacles: Rect[]): [Side, Side] {
  // Cards well apart sideways (a reference column): try a side-to-side curve first.
  const gapRight = t.x - (s.x + s.width);
  const gapLeft = s.x - (t.x + t.width);
  if (Math.max(gapRight, gapLeft) >= 60) {
    const [ss, ts]: [Side, Side] = gapRight >= 60 ? ["right", "left"] : ["left", "right"];
    const c = curve(port(s, ss, 0), ss, port(t, ts, 0), ts);
    if (!routeHits(c.points, obstacles, s, t)) return [ss, ts];
  }
  if (t.y >= s.y + s.height) return ["bottom", "top"];
  if (s.y >= t.y + t.height) return ["top", "bottom"];
  const rightward = t.x >= s.x + s.width;
  const [ss, ts]: [Side, Side] = rightward ? ["right", "left"] : ["left", "right"];
  const direct = curve(port(s, ss, 0), ss, port(t, ts, 0), ts);
  if (!polylineHits(direct.points, obstacles)) return [ss, ts];
  // Same row with cards in between: arc over the row through the lane above it.
  return ["top", "top"];
}

/** Spread several lines that share one side of a card so arrowheads do not pile up. */
function assignOffsets(plans: Plan[]): Map<string, { so: number; to: number }> {
  const groups = new Map<string, { plan: Plan; end: "s" | "t"; key: number }[]>();
  for (const p of plans) {
    const other = (r: Rect, side: Side) => (side === "top" || side === "bottom" ? r.x + r.width / 2 : r.y + r.height / 2);
    const sKey = `${p.req.source}|${p.ss}`;
    const tKey = `${p.req.target}|${p.ts}`;
    groups.set(sKey, [...(groups.get(sKey) ?? []), { plan: p, end: "s", key: other(p.t, p.ss) }]);
    groups.set(tKey, [...(groups.get(tKey) ?? []), { plan: p, end: "t", key: other(p.s, p.ts) }]);
  }
  const out = new Map<string, { so: number; to: number }>();
  for (const p of plans) out.set(p.req.id, { so: 0, to: 0 });
  for (const [, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.key - b.key || a.plan.req.id.localeCompare(b.plan.req.id));
    const sample = list[0].plan;
    const r = list[0].end === "s" ? sample.s : sample.t;
    const side = list[0].end === "s" ? sample.ss : sample.ts;
    const span = (side === "top" || side === "bottom" ? r.width * 0.6 : r.height * 0.5);
    const step = Math.min(30, span / (list.length - 1));
    list.forEach((item, i) => {
      const off = (i - (list.length - 1) / 2) * step;
      const o = out.get(item.plan.req.id)!;
      if (item.end === "s") o.so = off;
      else o.to = off;
    });
  }
  return out;
}

export function routeEdges(rects: Map<string, Rect>, requests: RouteRequest[]): Map<string, Route> {
  const all = [...rects.entries()];
  const bounds = all.reduce(
    (b, [, r]) => ({ minX: Math.min(b.minX, r.x), maxX: Math.max(b.maxX, r.x + r.width) }),
    { minX: Infinity, maxX: -Infinity },
  );

  const plans: Plan[] = [];
  for (const req of requests) {
    const s = rects.get(req.source);
    const t = rects.get(req.target);
    if (!s || !t) continue;
    const obstacles = all.filter(([id]) => id !== req.source && id !== req.target).map(([, r]) => inflate(r));
    const [ss, ts] = sidesFor(s, t, obstacles);
    plans.push({ req, s, t, ss, ts, obstacles });
  }
  const offsets = assignOffsets(plans);
  const laneUse = new Map<number, number>();
  const lane = (y: number) => {
    const key = Math.round(y);
    const k = laneUse.get(key) ?? 0;
    laneUse.set(key, k + 1);
    const step = Math.ceil(k / 2) * LANE_STEP * (k % 2 ? -1 : 1);
    return y + Math.max(-LANE_MAX, Math.min(LANE_MAX, step));
  };

  const stubUse = new Map<string, number>();
  const stub = (x: number, dir: number) => {
    const key = `${Math.round(x)}|${dir}`;
    const k = stubUse.get(key) ?? 0;
    stubUse.set(key, k + 1);
    return 22 + Math.min(k, 8) * 12;
  };

  const out = new Map<string, Route>();
  for (const plan of plans) {
    const { req, s, t, ss, ts, obstacles } = plan;
    const off = offsets.get(req.id)!;
    const a = port(s, ss, off.so);
    const b = port(t, ts, off.to);

    const finish = (points: Pt[], path: string, hits: number): Route => ({ id: req.id, path, points, mid: midpoint(points), clear: hits === 0 });

    const direct = curve(a, ss, b, ts);
    if (ss !== "top" || ts !== "top") {
      const hits = routeHits(direct.points, obstacles, s, t);
      if (!hits) {
        out.set(req.id, finish(direct.points, direct.path, 0));
        continue;
      }
    }

    // Orthogonal candidates through the empty lane next to each end.
    const sy = ss === "bottom" ? s.y + s.height + V_GAP / 2 : s.y - V_GAP / 2;
    const ty = ts === "top" ? t.y - V_GAP / 2 : t.y + t.height + V_GAP / 2;
    const candidates: Pt[][] = [];
    if (ss === "left" || ss === "right") {
      // A side-to-side line that was blocked: arc over the row instead.
      const over = Math.min(s.y, t.y) - V_GAP / 2;
      const a2 = port(s, "top", off.so);
      const b2 = port(t, "top", off.to);
      candidates.push([a2, { x: a2.x, y: over }, { x: b2.x, y: over }, b2]);
    } else {
      candidates.push([a, { x: a.x, y: ty }, { x: b.x, y: ty }, b]);
      candidates.push([a, { x: a.x, y: sy }, { x: b.x, y: sy }, b]);
      const xs = new Set<number>([bounds.minX - 36, bounds.maxX + 36]);
      for (const o of obstacles) {
        xs.add(o.x - 14);
        xs.add(o.x + o.width + 14);
      }
      const centre = (a.x + b.x) / 2;
      for (const cx of [...xs].sort((p, q) => Math.abs(p - centre) - Math.abs(q - centre))) {
        candidates.push([a, { x: a.x, y: sy }, { x: cx, y: sy }, { x: cx, y: ty }, { x: b.x, y: ty }, b]);
      }
    }

    // Leave through a side into the corridor beside the card (reference column), then use a lane.
    const tRight = t.x + t.width / 2 >= s.x + s.width / 2;
    const aS = port(s, tRight ? "right" : "left", 0);
    const bS = port(t, tRight ? "left" : "right", 0);
    // Each line leaving or entering through a side gets its own track in that channel.
    const x1 = aS.x + (tRight ? 1 : -1) * stub(aS.x, tRight ? 1 : -1);
    const x2 = bS.x + (tRight ? -1 : 1) * stub(bS.x, tRight ? -1 : 1);
    const tAbove = t.y - V_GAP / 2;
    const tBelow = t.y + t.height + V_GAP / 2;
    const sAbove = s.y - V_GAP / 2;
    const sBelow = s.y + s.height + V_GAP / 2;
    const tTop = port(t, "top", off.to);
    const tBottom = port(t, "bottom", off.to);
    const sTop = port(s, "top", off.so);
    const sBottom = port(s, "bottom", off.so);
    candidates.push(
      [aS, { x: x1, y: aS.y }, { x: x1, y: tAbove }, { x: tTop.x, y: tAbove }, tTop],
      [aS, { x: x1, y: aS.y }, { x: x1, y: tBelow }, { x: tBottom.x, y: tBelow }, tBottom],
      [sTop, { x: sTop.x, y: sAbove }, { x: x2, y: sAbove }, { x: x2, y: bS.y }, bS],
      [sBottom, { x: sBottom.x, y: sBelow }, { x: x2, y: sBelow }, { x: x2, y: bS.y }, bS],
      [aS, { x: x1, y: aS.y }, { x: x1, y: tAbove }, { x: x2, y: tAbove }, { x: x2, y: bS.y }, bS],
      [aS, { x: x1, y: aS.y }, { x: x1, y: sAbove }, { x: x2, y: sAbove }, { x: x2, y: bS.y }, bS],
    );

    let best: { pts: Pt[]; hits: number } | undefined;
    for (const pts of candidates) {
      const hits = routeHits(pts, obstacles, s, t);
      if (!best || hits < best.hits) best = { pts, hits };
      if (!hits) break;
    }
    const chosen = best!.pts.map((p) => ({ ...p }));
    // Spread lines that share a lane, keeping the end segments where they are.
    if (chosen.length >= 4) {
      const shared = new Map<number, number>();
      for (let i = 1; i < chosen.length - 2; i++) {
        if (chosen[i].y === chosen[i + 1].y) {
          const y = shared.get(chosen[i].y) ?? lane(chosen[i].y);
          shared.set(chosen[i].y, y);
        }
      }
      for (const p of chosen.slice(1, -1)) if (shared.has(p.y)) p.y = shared.get(p.y)!;
    }
    out.set(req.id, finish(chosen, rounded(chosen), routeHits(chosen, obstacles, s, t)));
  }
  return out;
}

/**
 * Parent-to-child lines. Children in the first row below the parent get a
 * gentle curve (as in the design). Children stacked further down hang off one
 * shared trunk on the given side of the group, then drop into the child from
 * the lane above it, so the lines read as one branching hierarchy line.
 */
export function routeTree(rects: Map<string, Rect>, edges: RouteRequest[], side: "left" | "right"): Map<string, Route> {
  const out = new Map<string, Route>();
  const byParent = new Map<string, RouteRequest[]>();
  for (const e of edges) byParent.set(e.source, [...(byParent.get(e.source) ?? []), e]);
  const all = [...rects.entries()];
  const fallback: RouteRequest[] = [];

  for (const [parentId, list] of byParent) {
    const p = rects.get(parentId);
    if (!p) continue;
    const kids = list.map((e) => ({ e, r: rects.get(e.target)! })).filter((k) => k.r);
    const firstRow = Math.min(...kids.map((k) => k.r.y));
    const left = Math.min(p.x, ...kids.map((k) => k.r.x));
    const right = Math.max(p.x + p.width, ...kids.map((k) => k.r.x + k.r.width));
    const trunkX = side === "left" ? left - 26 : right + 26;
    const below = p.y + p.height + V_GAP / 2;
    const start: Pt = { x: p.x + p.width / 2 + (side === "left" ? -1 : 1) * p.width * 0.32, y: p.y + p.height };
    for (const { e, r } of kids) {
      const obstacles = all.filter(([id]) => id !== e.source && id !== e.target).map(([, x]) => inflate(x));
      const end: Pt = { x: r.x + r.width / 2, y: r.y };
      if (r.y === firstRow) {
        const c = curve({ x: p.x + p.width / 2 + Math.max(-p.width * 0.3, Math.min(p.width * 0.3, (end.x - p.x - p.width / 2) * 0.25)), y: start.y }, "bottom", end, "top");
        if (!routeHits(c.points, obstacles, p, r)) {
          out.set(e.id, { id: e.id, path: c.path, points: c.points, mid: midpoint(c.points), clear: true });
          continue;
        }
      }
      const lane = r.y - V_GAP / 2 + 10;
      // Enter off-centre, on the trunk side, so prerequisite arrows keep the middle.
      const branch: Pt = { x: r.x + r.width * (side === "left" ? 0.18 : 0.82), y: r.y };
      const pts: Pt[] = [start, { x: start.x, y: below }, { x: trunkX, y: below }, { x: trunkX, y: lane }, { x: branch.x, y: lane }, branch];
      const hits = routeHits(pts, obstacles, p, r);
      if (hits) {
        fallback.push(e);
        continue;
      }
      out.set(e.id, { id: e.id, path: rounded(pts), points: pts, mid: midpoint(pts), clear: true });
    }
  }
  for (const [id, r] of routeEdges(rects, fallback)) out.set(id, r);
  return out;
}
