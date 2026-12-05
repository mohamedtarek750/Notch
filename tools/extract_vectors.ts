// Runs the reference learning functions (reference/tilwa/src/server/learning.ts, read-only)
// on fixed inputs and writes tests/vectors/*.json. Run from the repo root:
//   node tools/extract_vectors.ts
// No dependencies: the pure functions are sliced out of the reference source, their types are
// stripped with node:module, and the few imports they need are stubbed.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const SRC = "reference/tilwa/src/server/learning.ts";
const OUT = "tests/vectors";
const src = readFileSync(SRC, "utf8");

function between(start: string, end: string): string {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`marker not found: ${start} .. ${end}`);
  return src.slice(a, b);
}

const slices = [
  between("export function bkt(", "export async function publishedPrerequisiteSupport("),
  between("/** Difficulty to serve next", "const difficultyOrder"),
  between("export const ASKED_OFTEN", "export type PathNode"),
  between("export async function learningPath(", "/** Descriptive first-vs-latest"),
  between("/** Descriptive first-vs-latest", "/** Review cards"),
  between("/** Next interval in days.", "async function recompute("),
];
// learnerSignals (inside the third slice) reads the DB through `tx` and majorCourses; both are stubbed.
const body = stripTypeScriptTypes(slices.join("\n").replaceAll("export ", ""));
class AppError extends Error {}
const makeRef = new Function(
  "AppError",
  "majorCourses",
  `${body}\nreturn { bkt, deriveObjective, qmsCounts, targetDifficulty, learningPath, learningGain, examReadiness, nextReviewInterval };`,
);
const ref = makeRef(AppError, async () => ["sibling-course"]);

const iso = (day: number, hour = 0) =>
  new Date(Date.UTC(2026, 0, day, hour)).toISOString();
const NOW = "2026-06-01T00:00:00.000Z";
const write = (name: string, cases: unknown[]) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(cases, null, 2) + "\n");
};
const asObj = (fn: () => unknown) => {
  try {
    return { expected: fn() };
  } catch (e) {
    return { error: (e as Error).constructor.name };
  }
};

// ---- bkt (inputs: prior, correct; default parameters) ----
const bktCases = [0.2, 0.001, 0.5, 0.9, 0.999, 0, 1, -3, 7].flatMap((prior) =>
  [true, false].map((correct) => ({
    input: { prior, correct },
    expected: ref.bkt(prior, correct),
  })),
);
write("bkt", bktCases);

// ---- deriveObjective ----
// Port input: [{is_correct, objective_id, occurred_at, assisted, family_id}] plus the objective to
// derive; attempts for other objectives are ignored. The domain applies the reference filters
// (drop assisted, first unassisted attempt per family, in input order) itself (D22).
type Att = {
  is_correct: boolean | null;
  objective_id: string;
  occurred_at: string;
  assisted: boolean;
  family_id: string;
};
const derive = (attempts: Att[], objectiveId: string, now = NOW) => {
  const refIn = attempts
    .filter((a) => a.objective_id === objectiveId)
    .map((a) => ({
      familyId: a.family_id,
      correct: a.is_correct,
      assisted: a.assisted,
      at: a.occurred_at,
    }));
  const r = ref.deriveObjective(refIn, new Date(now));
  return {
    status: r.status,
    independent_families: r.independentFamilies,
    correct_families: r.correctFamilies,
    total_attempts: r.totalAttempts,
    assisted_attempts: r.assistedAttempts,
    last_evidence_at: r.lastEvidenceAt,
    bkt_probability: r.bkt.probability,
    needs_probe: r.needsProbe,
    evidence_type: r.evidenceType,
  };
};
const d = (day: number) => `2026-05-${String(day).padStart(2, "0")}T10:00:00.000Z`;
let fam = 0;
const A = (
  is_correct: boolean | null,
  occurred_at: string,
  extra: Partial<Att> = {},
): Att => ({
  is_correct,
  objective_id: "o1",
  occurred_at,
  assisted: false,
  family_id: `f${fam++}`,
  ...extra,
});
const OLD = "2025-12-01T10:00:00.000Z";
const deriveSets: Att[][] = [
  [],
  [A(true, d(1))],
  [A(false, d(1))],
  [A(true, d(1)), A(true, d(2))],
  [A(true, d(1)), A(false, d(2)), A(true, d(3))],
  // out of order input: the reference sorts by time before running the tracer
  [A(true, d(9)), A(false, d(2)), A(true, d(5))],
  // old evidence only: unassessed, but the tracer still sees it
  [A(true, OLD), A(true, "2025-12-02T10:00:00.000Z")],
  [A(false, OLD), A(true, d(3)), A(true, d(4))],
  // null correctness is not evidence but still counts as an attempt
  [A(null, d(1)), A(true, d(2))],
  Array.from({ length: 8 }, (_, i) => A(true, d(i + 1))),
  Array.from({ length: 6 }, (_, i) => A(i % 2 === 0, d(i + 1))),
  // the reference's own cases: a single assisted answer, a repeated family, stale evidence
  [A(true, d(1), { assisted: true, family_id: "a" })],
  [A(true, d(1), { family_id: "a" }), A(true, d(2), { family_id: "a" })],
  [A(true, "2024-01-01T00:00:00.000Z", { family_id: "a" })],
  // assisted attempts are dropped, unassisted ones in other families still count
  [
    A(true, d(1), { assisted: true, family_id: "a" }),
    A(true, d(2), { family_id: "b" }),
    A(false, d(3), { assisted: true, family_id: "c" }),
    A(true, d(4), { family_id: "d" }),
  ],
  // an assisted attempt does not claim its family: the later unassisted one is the first
  [
    A(true, d(1), { assisted: true, family_id: "a" }),
    A(false, d(2), { family_id: "a" }),
    A(true, d(3), { family_id: "a" }),
  ],
  // repeated family: only the first unassisted attempt counts, even when it was wrong
  [
    A(false, d(1), { family_id: "a" }),
    A(true, d(2), { family_id: "a" }),
    A(true, d(3), { family_id: "a" }),
    A(true, d(4), { family_id: "b" }),
  ],
  // dedup follows input order, not time: the later-dated attempt comes first in the list
  [A(true, d(9), { family_id: "a" }), A(false, d(1), { family_id: "a" }), A(true, d(5), { family_id: "b" })],
  // attempts for another objective are ignored
  [A(true, d(1)), A(false, d(2), { objective_id: "o2" }), A(true, d(3))],
  // only assisted and non-boolean attempts: unassessed
  [A(true, d(1), { assisted: true }), A(null, d(2))],
];
write(
  "derive_objective",
  deriveSets.map((attempts) => ({
    input: { attempts, objective_id: "o1", now: NOW },
    expected: derive(attempts, "o1"),
  })),
);

// ---- qmsCounts ----
const qmsIn = [
  [10, 8, 6],
  [0, 0, 0],
  [5, 0, 0],
  [5, 5, 5],
  [3, 5, 1],
  [5, 3, 4],
  [-1, 0, 0],
  [5, -1, 0],
  [5, 3, -1],
];
write(
  "qms_counts",
  qmsIn.map(([eligible, assessed, attaining]) => {
    const r = asObj(() => {
      const x = ref.qmsCounts(eligible, assessed, attaining);
      return x;
    });
    return { input: { eligible, assessed, attaining }, ...r };
  }),
);

// ---- targetDifficulty ----
const tdIn = [
  undefined,
  {},
  { independentFamilies: 0 },
  { status: "secure", independentFamilies: 3, correctFamilies: 3 },
  { status: "developing", independentFamilies: 2, correctFamilies: 1 },
  { status: "developing", independentFamilies: 2, correctFamilies: 0 },
  { status: "developing", independentFamilies: 1 },
];
write(
  "target_difficulty",
  tdIn.map((s) => ({
    input: s === undefined ? null : {
      status: s.status ?? null,
      independent_families: s.independentFamilies ?? null,
      correct_families: s.correctFamilies ?? null,
    },
    expected: ref.targetDifficulty(s),
  })),
);

// ---- nextReviewInterval ----
const nriCases = [];
for (const previous of [0, 1, 2, 5, 10, 25, 30, 60])
  for (const rating of ["easy", "medium", "hard"])
    for (const picked of [true, false, null])
      nriCases.push({
        input: { previous, rating, picked_correctly: picked },
        expected: ref.nextReviewInterval(previous, rating, picked),
      });
write("next_review_interval", nriCases);

// ---- learningGain ----
// Port input: [{learner_id, objective_id, is_correct, occurred_at, assisted, family_id}];
// learner_id is an opaque grouping key. Assisted attempts are skipped (reference).
type GainIn = {
  learner_id: string;
  objective_id: string;
  is_correct: boolean | null;
  occurred_at: string;
  assisted: boolean;
  family_id: string;
};
const G = (learner: string, obj: string, ok: boolean | null, at: string, assisted = false): GainIn => ({
  learner_id: learner, objective_id: obj, is_correct: ok, occurred_at: at, assisted, family_id: `g${fam++}`,
});
const gainSet = (n: number, obj: string, pattern: (i: number) => [boolean, boolean], prefix = "l"): GainIn[] =>
  Array.from({ length: n }, (_, i) => {
    const [a, b] = pattern(i);
    return [G(`${prefix}${i}`, obj, a, d(1)), G(`${prefix}${i}`, obj, b, d(2))];
  }).flat();
const gainInputs: { attempts: GainIn[]; minimum_group?: number }[] = [
  { attempts: [] },
  { attempts: gainSet(5, "o1", (i) => [false, i < 4]) },
  { attempts: gainSet(4, "o1", () => [false, true]) },
  { attempts: [...gainSet(6, "o1", (i) => [i < 2, i < 5]), ...gainSet(5, "o2", () => [true, true])] },
  // a learner with a single attempt is not a pair; out-of-order times are sorted
  {
    attempts: [
      ...gainSet(5, "o1", () => [false, true]),
      G("solo", "o1", true, d(1)),
      G("l0", "o1", false, d(20)),
    ],
  },
  { attempts: gainSet(3, "o1", (i) => [false, i > 0]), minimum_group: 3 },
  // exactly at and just under the minimum cohort size
  { attempts: gainSet(5, "o1", (i) => [i === 0, true]), minimum_group: 5 },
  { attempts: gainSet(5, "o1", (i) => [i === 0, true]), minimum_group: 6 },
  // an assisted second attempt leaves the learner with one attempt: not a pair, cohort shrinks to 4
  {
    attempts: [
      ...gainSet(4, "o1", () => [false, true]),
      G("h", "o1", false, d(1)),
      G("h", "o1", true, d(2), true),
    ],
  },
  // an assisted attempt does not change a learner's first or latest unassisted result
  {
    attempts: [
      ...gainSet(5, "o1", () => [false, true]),
      G("l0", "o1", false, d(30), true),
      G("l1", "o1", true, d(1), true),
    ],
  },
  // non-boolean outcomes are skipped; objectives and learners interleave
  {
    attempts: [
      ...gainSet(5, "o1", (i) => [i % 2 === 0, true]),
      G("l0", "o1", null, d(31)),
      ...gainSet(5, "o2", (i) => [false, i > 1], "m"),
      ...gainSet(2, "o3", () => [true, true], "n"),
    ],
  },
  // cohort of one-attempt learners only
  { attempts: Array.from({ length: 7 }, (_, i) => G(`s${i}`, "o1", i % 2 === 0, d(1))) },
];
write(
  "learning_gain",
  gainInputs.map(({ attempts, minimum_group }) => {
    const refIn = attempts.map((a) => ({
      id: "x",
      kind: "attempt",
      ownerId: a.learner_id,
      data: { objectiveId: a.objective_id, correct: a.is_correct, at: a.occurred_at, assisted: a.assisted },
    }));
    const out = minimum_group ? ref.learningGain(refIn, minimum_group) : ref.learningGain(refIn);
    return {
      input: { attempts, minimum_group: minimum_group ?? 5 },
      expected: out.map((r: Record<string, unknown>) =>
        r.suppressed
          ? { objective_id: r.objectiveId, suppressed: true, minimum_group_size: r.minimumGroupSize }
          : {
              objective_id: r.objectiveId,
              suppressed: false,
              learners: r.learners,
              first_correct: r.firstCorrect,
              latest_correct: r.latestCorrect,
              first_rate: r.firstRate,
              latest_rate: r.latestRate,
            },
      ),
    };
  }),
);

// ---- examReadiness ----
// Port input: exams [{id,name,date,concepts:[{concept_id,weight,label}]}],
// states [{objective_id,status,probability}], objectives [{objective_id,title}].
const exams = [
  {
    id: "e1",
    name: "Midterm",
    date: "2026-06-21",
    concepts: [
      { concept_id: "a", weight: 3, label: null },
      { concept_id: "b", weight: 2, label: "B label" },
      { concept_id: "c", weight: 1, label: null },
      { concept_id: "d", weight: 1, label: null },
      { concept_id: "e", weight: 4, label: null },
    ],
  },
  { id: "e2", name: "Past", date: "2026-05-01", concepts: [{ concept_id: "a", weight: 1, label: null }] },
  { id: "e3", name: "Empty", date: "2026-07-01", concepts: [] },
  { id: "e4", name: "Strong", date: "2026-06-02", concepts: [{ concept_id: "a", weight: 1, label: null }] },
];
const states = [
  { objective_id: "c:a", status: "secure", probability: 0.99 },
  { objective_id: "c:b", status: "developing", probability: 0.4 },
  { objective_id: "c:c", status: "unassessed", probability: 0.2 },
];
const objectives = [
  { objective_id: "c:a", title: { ar: "أ", en: "A" } },
  { objective_id: "c:b", title: { ar: "ب", en: "B" } },
  { objective_id: "c:c", title: { ar: "ج", en: "C" } },
];
// Math.round half-up boundaries: 'about' (raw*100/5 = 8.5), assessed share (1/8 = 12.5) and the
// suggested minutes (5 weak concepts over 8 days = 2.5 steps of 5). Python's round() would differ.
const edge = (id: string, date: string, concepts: { concept_id: string; weight: number; label: null }[]) => ({
  id, name: id, date, concepts,
});
const C = (concept_id: string, weight = 1) => ({ concept_id, weight, label: null });
const boundaryStates = [
  { objective_id: "c:h", status: "developing", probability: 0.425 },
  { objective_id: "c:q", status: "developing", probability: 0.2 },
  ...["s1", "s2", "s3"].map((c) => ({ objective_id: `c:${c}`, status: "secure", probability: 0.9 })),
];
const boundaryExams = [
  edge("half-about", "2026-06-21", [C("h")]),
  edge("half-share", "2026-06-21", [C("q"), ...["u1", "u2", "u3", "u4", "u5", "u6", "u7"].map((c) => C(c))]),
  edge("half-minutes", "2026-06-09", [C("u1"), C("u2"), C("u3"), C("u4"), C("u5"), C("s1"), C("s2"), C("s3")]),
];
const readinessInputs = [
  { exams: boundaryExams, states: boundaryStates, objectives: [] as typeof objectives },
  { exams, states, objectives },
  { exams, states: [], objectives: [] },
  { exams: [exams[0]], states: states.map((s) => ({ ...s, probability: 0.9, status: "secure" })), objectives },
  { exams: [exams[3]], states, objectives },
];
write(
  "exam_readiness",
  readinessInputs.map((inp) => {
    const refExams = inp.exams.map((e) => ({
      id: e.id,
      kind: "exam",
      ownerId: null,
      data: {
        name: e.name,
        date: e.date,
        concepts: e.concepts.map((c) => ({ conceptId: c.concept_id, weight: c.weight, label: c.label })),
      },
    }));
    const refStates = inp.states.map((s) => ({
      id: "s",
      kind: "state",
      ownerId: "u",
      data: { objectiveId: s.objective_id, status: s.status, bkt: { probability: s.probability } },
    }));
    const refObjectives = inp.objectives.map((o) => ({
      id: "o",
      kind: "objective",
      ownerId: null,
      data: { objectiveId: o.objective_id, title: o.title },
    }));
    const out = ref.examReadiness(refExams, refStates, refObjectives, new Date(NOW));
    return {
      input: { ...inp, now: NOW },
      expected: out.map((r: any) => ({
        exam_id: r.examId,
        name: r.name,
        date: r.date,
        days_left: r.daysLeft,
        about: r.about,
        assessed_share: r.assessedShare,
        costliest: r.costliest.map((c: any) => ({
          concept_id: c.conceptId,
          label: c.label,
          objective_id: c.objectiveId,
          weight: c.weight,
          probability: c.probability,
          assessed: c.assessed,
        })),
        suggested_minutes_per_day: r.suggestedMinutesPerDay,
        concepts: r.concepts,
      })),
    };
  }),
);

// ---- learningPath ----
// Port input: concepts, prerequisite edges, objective_of (concept -> objective), states
// (objective -> {status, probability}), elsewhere (concept -> {status, course_id}), asked (concept -> n).
const L = (id: string) => ({ ar: `ع-${id}`, en: `en-${id}` });
type PathIn = {
  concepts: string[];
  edges: [string, string][];
  objective_of: Record<string, string>;
  states: Record<string, { status: string; probability: number | null }>;
  elsewhere: Record<string, { status: string; course_id: string }>;
  asked: Record<string, number>;
};
async function path(inp: PathIn) {
  const graph = {
    concepts: inp.concepts.map((id) => ({ id, label: L(id) })),
    edges: [
      ...inp.edges.map(([from, to]) => ({ from, to, type: "prerequisite" })),
      { from: inp.concepts[0] ?? "x", to: inp.concepts[0] ?? "x", type: "related" },
    ],
  };
  const stateRow = (objectiveId: string, s: { status: string; probability: number | null }, course?: string) => ({
    id: `s:${objectiveId}`,
    kind: "state",
    owner_id: "u",
    course_id: course ?? "course",
    data: { objectiveId, status: s.status, ...(s.probability === null ? {} : { bkt: { probability: s.probability } }) },
  });
  const tx = {
    async query(sql: string) {
      if (sql.includes("kind='graph_release'"))
        return { rows: [{ id: "rel1", kind: "graph_release", owner_id: null, data: { publishedAt: "2026-01-01", graph } }] };
      if (sql.includes("kind='objective'"))
        return {
          rows: Object.entries(inp.objective_of).map(([conceptId, objectiveId]) => ({
            id: `objective:${objectiveId}`, kind: "objective", owner_id: null, data: { objectiveId, conceptId },
          })),
        };
      if (sql.includes("kind='state'") && sql.includes("ANY("))
        return {
          rows: Object.entries(inp.elsewhere).map(([conceptId, e]) =>
            stateRow(`c:${conceptId}`, { status: e.status, probability: null }, e.course_id),
          ),
        };
      if (sql.includes("kind='state'"))
        return { rows: Object.entries(inp.states).map(([o, s]) => stateRow(o, s)) };
      if (sql.includes("kind='tutor_memory'"))
        return {
          rows: Object.entries(inp.asked).flatMap(([conceptId, n]) =>
            Array.from({ length: n }, () => ({ concepts: [conceptId] })),
          ),
        };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const out = await ref.learningPath(tx, { tenantId: "t", courseId: "course" }, "u");
  const node = (n: any) => ({
    concept_id: n.conceptId,
    objective_id: n.objectiveId,
    status: n.status,
    blocked_by: n.blockedBy.map((b: any) => ({ concept_id: b.conceptId, status: b.status })),
    mastery: n.mastery,
    unlocks: n.unlocks.map((u: any) => u.conceptId),
    covered: n.covered.map((u: any) => u.conceptId),
    known_from: n.knownFrom ?? null,
    asked_tutor: n.askedTutor ?? null,
  });
  return { nodes: out.nodes.map(node), next: out.next ? node(out.next) : null };
}
const obj = (...ids: string[]) => Object.fromEntries(ids.map((i) => [i, `c:${i}`]));
const pathInputs: PathIn[] = [
  { concepts: [], edges: [], objective_of: {}, states: {}, elsewhere: {}, asked: {} },
  // chain a -> b -> c, nothing assessed
  { concepts: ["a", "b", "c"], edges: [["a", "b"], ["b", "c"]], objective_of: obj("a", "b", "c"), states: {}, elsewhere: {}, asked: {} },
  // c secure implies a, b inferred (no blocking)
  {
    concepts: ["a", "b", "c"], edges: [["a", "b"], ["b", "c"]], objective_of: obj("a", "b", "c"),
    states: { "c:c": { status: "secure", probability: 0.93 } }, elsewhere: {}, asked: {},
  },
  // developing prerequisite blocks; asked-often withdraws inference
  {
    concepts: ["a", "b", "c", "d"], edges: [["a", "c"], ["b", "c"], ["c", "d"]], objective_of: obj("a", "b", "c", "d"),
    states: { "c:a": { status: "developing", probability: 0.45 }, "c:d": { status: "secure", probability: 0.9 } },
    elsewhere: { b: { status: "developing", course_id: "other" } }, asked: { c: 3, a: 2 },
  },
  // an unassessable prerequisite concept (no objective) never blocks; relevant via edge
  {
    concepts: ["p", "a"], edges: [["p", "a"]], objective_of: obj("a"),
    states: { "c:a": { status: "developing", probability: 0.3 } }, elsewhere: { a: { status: "secure", course_id: "x" } }, asked: {},
  },
  // diamond; tutor questions bring a concept first among the free ones
  {
    concepts: ["r", "x", "y", "z"], edges: [["r", "x"], ["r", "y"], ["x", "z"], ["y", "z"]], objective_of: obj("r", "x", "y", "z"),
    states: { "c:r": { status: "secure", probability: 0.95 } }, elsewhere: {}, asked: { y: 4, x: 1 },
  },
  // every objective secure: no next
  {
    concepts: ["a", "b"], edges: [["a", "b"]], objective_of: obj("a", "b"),
    states: { "c:a": { status: "secure", probability: 0.9 }, "c:b": { status: "secure", probability: 0.9 } }, elsewhere: {}, asked: {},
  },
  // edge to a concept that is not in the release is ignored
  {
    concepts: ["a"], edges: [["ghost", "a"]], objective_of: obj("a"),
    states: {}, elsewhere: {}, asked: {},
  },
];
write(
  "learning_path",
  await Promise.all(pathInputs.map(async (input) => ({ input, expected: await path(input) }))),
);

console.log("vectors written to", OUT);
