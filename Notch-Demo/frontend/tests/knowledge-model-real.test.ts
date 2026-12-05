import { test } from "node:test";
import assert from "node:assert/strict";
import { buildView, conceptDetails, indexModel, referenceId, validateModel } from "@/features/knowledge-model/model";
import { courseModel, courseNodeId, lectureNodeId, majorNodeId, majorOf, outsideNodeId, placeInMajor, type CourseSource } from "@/features/knowledge-model/real-data";
import { RELATION_STYLES, legendItems, stylesFor } from "@/features/knowledge-model/relations";
import { layoutForView, overlaps } from "@/features/knowledge-model/layout";
import { SAMPLE_MODEL } from "@/features/knowledge-model/sample-data";
import type { ConfidenceConcept, GraphRelease, Material } from "@/services/api-types";

const lecture = (id: string, n: number | null, pages: string[], extra: Partial<Material> = {}): Material => ({
  id,
  title: `Lecture ${n ?? "?"} ${id}`,
  role: "instructor",
  status: "published",
  lecture_number: n,
  pages: pages.map((p, i) => ({ id: p, page: i + 1, status: "approved" })),
  ...extra,
});

// Uploaded in a different order from their numbers.
const lectures = [lecture("m3", 3, ["p3a"]), lecture("m1", 1, ["p1a", "p1b"]), lecture("m2", 2, ["p2a"])];

const graph: GraphRelease = {
  release_id: "r1",
  concepts: [
    { id: "vec", label: { en: "Vector", ar: "متجه" }, evidence_ids: ["ref-1", "p1a"] },
    { id: "mat", label: { en: "Matrix", ar: "مصفوفة" }, evidence_ids: ["p1b"] },
    { id: "reg", label: { en: "Regression", ar: "" }, evidence_ids: ["p2a", "p1a"] },
    { id: "cls", label: { en: "Classification", ar: "التصنيف" }, evidence_ids: ["p3a"] },
    { id: "bg", label: { en: "Background idea", ar: "فكرة خلفية" }, evidence_ids: ["ref-2"] },
    { id: "gone", label: { en: "Rejected idea", ar: "فكرة مرفوضة" }, evidence_ids: ["p2a"] },
  ],
  edges: [
    { from: "vec", to: "mat", type: "prerequisite" },
    { from: "mat", to: "reg", type: "prerequisite" },
    { from: "reg", to: "cls", type: "related" },
    { from: "mat", to: "vec", type: "part_of" },
    { from: "reg", to: "cls", type: "is_a" },
    { from: "bg", to: "reg", type: "optional_bridge" },
    { from: "cls", to: "reg", type: "brand_new_type" },
    { from: "gone", to: "cls", type: "prerequisite" },
    { from: "vec", to: "missing", type: "prerequisite" },
  ],
};

const confidence: ConfidenceConcept[] = [
  { id: "gone", label: { en: "Rejected idea", ar: "فكرة مرفوضة" }, status: "rejected", confidence: 20, scoring_error: null },
  { id: "w1", label: { en: "Gradient", ar: "التدرج" }, status: "needs_approval", confidence: 40, scoring_error: null },
  { id: "w2", label: { en: "Loss", ar: "" }, status: "scoring", confidence: null, scoring_error: null },
  { id: "w3", label: { en: "Never shown", ar: "مرفوض" }, status: "rejected", confidence: 10, scoring_error: null },
  { id: "mat", label: { en: "Matrix", ar: "مصفوفة" }, status: "needs_approval", confidence: 50, scoring_error: null },
];

const source: CourseSource = {
  course: { id: "CET351", title: { en: "Machine Learning", ar: "تعلم الآلة" } },
  lectures,
  graph,
  confidence,
  lectureHref: (m) => `/instructor/semester/lectures/${m.id}?course=CET351`,
};
const model = courseModel(source);
const node = (id: string) => model.nodes.find((n) => n.id === id);
const styles = stylesFor(model.relationships.map((r) => r.type));

test("real course: lectures in lecture-number order, concepts on the first lecture page they cite", () => {
  assert.deepEqual(validateModel(model, styles), []);
  assert.equal(node(courseNodeId("CET351"))?.parentId, null);
  const order = model.nodes.filter((n) => n.level === "lecture").sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((n) => n.id);
  assert.deepEqual(order, [lectureNodeId("m1"), lectureNodeId("m2"), lectureNodeId("m3"), outsideNodeId("CET351")]);
  assert.equal(node("vec")?.parentId, lectureNodeId("m1"), "reference page skipped, first lecture page wins");
  assert.equal(node("reg")?.parentId, lectureNodeId("m2"), "first cited page, not the lowest lecture");
  assert.equal(node("cls")?.parentId, lectureNodeId("m3"));
  assert.equal(node("bg")?.parentId, outsideNodeId("CET351"), "cites no lecture page");
  assert.equal(node(lectureNodeId("m1"))?.href, "/instructor/semester/lectures/m1?course=CET351");
});

test("real course: lectures still processing or failed are left out", () => {
  const m = courseModel({ ...source, lectures: [...lectures, lecture("m4", 4, ["p4"], { status: "processing" }), lecture("m5", 5, [], { status: "failed" })] });
  assert.ok(!m.nodes.some((n) => n.id === lectureNodeId("m4") || n.id === lectureNodeId("m5")));
});

test("real course: bilingual names, no definitions, nothing from the sample", () => {
  assert.deepEqual(node("vec")?.name, { en: "Vector", ar: "متجه" });
  assert.deepEqual(node("reg")?.name, { en: "Regression", ar: "Regression" }, "missing Arabic falls back to English");
  for (const n of model.nodes) assert.equal(n.definition, undefined, `${n.id} has no definition`);
  const sampleIds = new Set([...SAMPLE_MODEL.nodes.map((n) => n.id), ...SAMPLE_MODEL.relationships.map((r) => r.id)]);
  for (const id of [...model.nodes.map((n) => n.id), ...model.relationships.map((r) => r.id)]) assert.ok(!sampleIds.has(id), `${id} is not sample data`);
  assert.equal(SAMPLE_MODEL.waiting, undefined);
});

test("real course: rejected concepts are hidden, waiting ones are listed apart, never as nodes", () => {
  assert.equal(node("gone"), undefined);
  assert.ok(!model.relationships.some((r) => r.from === "gone" || r.to === "gone"));
  assert.deepEqual(
    model.waiting?.map((w) => [w.id, w.status, w.name.ar]),
    [["w1", "needs_approval", "التدرج"], ["w2", "scoring", "Loss"]],
  );
  assert.ok(!model.nodes.some((n) => n.id === "w1" || n.id === "w2" || n.id === "w3"));
  assert.ok(node("mat"), "a published concept stays published while a new revision waits");
  assert.ok(!model.waiting?.some((w) => w.id === "mat"));
});

test("real course: each relationship keeps its own type; only prerequisites are drawn as prerequisites", () => {
  const types = (from: string, to: string) => model.relationships.filter((r) => r.from === from && r.to === to).map((r) => r.type).sort();
  assert.deepEqual(types("reg", "cls"), ["is_a", "related"]);
  assert.deepEqual(types("mat", "vec"), ["part_of"]);
  assert.deepEqual(types("bg", "reg"), ["optional_bridge"]);
  assert.deepEqual(types("cls", "reg"), ["brand_new_type"]);
  assert.ok(!model.relationships.some((r) => r.to === "missing"), "links to unknown concepts are dropped");

  for (const [key, style] of Object.entries(styles)) {
    if (key === "prerequisite") continue;
    assert.equal(style.layered, false, `${key} does not order the layout like a prerequisite`);
    assert.notEqual(style.color, RELATION_STYLES.prerequisite.color, `${key} has its own colour`);
    assert.ok(style.dash, `${key} is dashed, unlike the solid prerequisite line`);
  }
  assert.equal(styles.brand_new_type.label.en, "brand_new_type", "unknown types are named by their key");
  assert.deepEqual(Object.keys(styles).sort(), ["brand_new_type", "is_a", "optional_bridge", "part_of", "prerequisite", "related"]);
  assert.ok(!("used_in" in styles), "the legend lists only types the course uses");
  const legend = legendItems(styles).map((l) => l.key);
  for (const key of Object.keys(styles)) assert.ok(legend.includes(key));

  const v = buildView(indexModel(model), { focusId: lectureNodeId("m1"), styles });
  const partOf = v.links.find((l) => l.type === "part_of");
  assert.ok(partOf?.directed && partOf.source === "mat" && partOf.target === "vec");
  assert.ok(!v.links.some((l) => l.type === "prerequisite" && l.source === "mat" && l.target === "vec"));
});

test("real course: a concept another lecture depends on shows as a reference, not a copy", () => {
  const i = indexModel(model);
  const v = buildView(i, { focusId: lectureNodeId("m2"), styles });
  const ref = v.nodes.find((n) => n.id === referenceId("mat"));
  assert.ok(ref?.reference, "Matrix (lecture 1) appears in lecture 2 as a reference");
  assert.equal(ref.nodeId, "mat");
  assert.ok(v.links.some((l) => l.type === "prerequisite" && l.source === referenceId("mat") && l.target === "reg" && l.reference));
  assert.equal(model.nodes.filter((n) => n.id === "mat").length, 1);
  const details = conceptDetails(i, "reg", styles);
  assert.deepEqual(details?.relations.find((g) => g.type === "prerequisite")?.incoming.map((n) => n.id), ["mat"]);
});

test("real course: views lay out without overlaps or lines through cards, both languages", async () => {
  const { routeEdges, routeTree } = await import("@/features/knowledge-model/routing");
  const i = indexModel(model);
  const layered = (t: string) => styles[t]?.layered ?? false;
  const allOpen = new Set(model.nodes.map((n) => n.id));
  const problems: string[] = [];
  for (const focus of model.nodes) {
    for (const expanded of [new Set<string>(), allOpen]) {
      for (const lang of ["en", "ar"] as const) {
        const v = buildView(i, { focusId: focus.id, styles, expanded });
        const rects = layoutForView(i, v, lang, layered);
        const list = [...rects.entries()];
        for (let a = 0; a < list.length; a++)
          for (let b = a + 1; b < list.length; b++)
            if (overlaps(list[a][1], list[b][1], 8)) problems.push(`${focus.id} ${lang}: ${list[a][0]} overlaps ${list[b][0]}`);
        const routes = new Map([...routeTree(rects, v.tree, lang === "ar" ? "right" : "left"), ...routeEdges(rects, v.links)]);
        for (const r of routes.values()) if (!r.clear) problems.push(`${focus.id} ${lang}: ${r.id} crosses a card`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("real course: nothing published gives the course and its lectures only", () => {
  const empty = courseModel({ ...source, graph: null, confidence: [] });
  assert.deepEqual(validateModel(empty), []);
  assert.deepEqual(empty.nodes.map((n) => n.level), ["course", "lecture", "lecture", "lecture"]);
  assert.deepEqual(empty.relationships, []);
  assert.deepEqual(empty.waiting, []);
});

test("real course: placed under its catalog major, or starting at the course when it has none", () => {
  const faculties = [
    { id: "f1", name: { en: "Computing and AI", ar: "الحاسبات" }, majors: [{ id: "major:abc", faculty_id: "f1", name: { en: "Data Science and AI", ar: "علوم البيانات والذكاء الاصطناعي" } }] },
  ];
  assert.equal(majorOf(null, faculties), undefined);
  assert.equal(majorOf("major:missing", faculties), undefined);
  const major = majorOf("major:abc", faculties);
  assert.deepEqual(major?.name, { en: "Data Science and AI", ar: "علوم البيانات والذكاء الاصطناعي" });

  assert.equal(placeInMajor(model, undefined), model);
  const placed = placeInMajor(model, major);
  assert.deepEqual(validateModel(placed, styles), []);
  const top = placed.nodes.filter((n) => !n.parentId);
  assert.deepEqual(top.map((n) => [n.id, n.level]), [[majorNodeId("major:abc"), "major"]]);
  assert.equal(placed.nodes.find((n) => n.id === courseNodeId("CET351"))?.parentId, majorNodeId("major:abc"));
  assert.equal(placed.nodes.length, model.nodes.length + 1);
  assert.deepEqual(placed.relationships, model.relationships);

  const v = buildView(indexModel(placed), { focusId: majorNodeId("major:abc"), styles });
  assert.deepEqual(v.nodes.map((n) => n.id).sort(), [courseNodeId("CET351"), majorNodeId("major:abc")]);
});

test("two courses: an imported concept lives once, in its home course, and shows as a reference elsewhere", async () => {
  const { coursesModel } = await import("@/features/knowledge-model/real-data");
  const math: CourseSource = {
    course: { id: "MATH", title: { en: "Mathematics for Data Science", ar: "الرياضيات لعلم البيانات" } },
    lectures: [lecture("mL1", 1, ["mp1", "mp2"])],
    graph: {
      concepts: [
        { id: "mm", label: { en: "Matrix Multiplication", ar: "ضرب المصفوفات" }, evidence_ids: ["mp1"], scope: "course" },
        { id: "prob", label: { en: "Conditional Probability", ar: "الاحتمال الشرطي" }, evidence_ids: ["mp2"], scope: "course" },
      ],
      edges: [{ from: "mm", to: "prob", type: "related" }],
    },
  };
  const ml: CourseSource = {
    course: { id: "CET351", title: { en: "Machine Learning", ar: "تعلم الآلة" } },
    lectures: [lecture("L1", 1, ["p1"])],
    graph: {
      concepts: [
        { id: "perc", label: { en: "Perceptron", ar: "البيرسبترون" }, evidence_ids: ["p1"], scope: "course" },
        // Imported from MATH; it cites an ML page, but it must not be filed under an ML lecture.
        { id: "mm", label: { en: "Matrix Multiplication", ar: "ضرب المصفوفات" }, evidence_ids: ["p1"], scope: "foundation", imported_from: "MATH" },
      ],
      edges: [{ from: "mm", to: "perc", type: "prerequisite" }],
    },
    prerequisites: ["MATH", "NOT-LOADED"],
  };
  const m = coursesModel([math, ml]);
  const styles2 = stylesFor(m.relationships.map((r) => r.type));
  assert.equal(m.nodes.filter((n) => n.id === "mm").length, 1, "no duplicate concept");
  assert.equal(m.nodes.find((n) => n.id === "mm")?.parentId, lectureNodeId("mL1"), "home is the Math lecture");
  assert.ok(m.relationships.some((r) => r.id === "course-prerequisite:MATH>CET351" && r.from === courseNodeId("MATH") && r.to === courseNodeId("CET351")));
  assert.ok(!m.relationships.some((r) => r.from.includes("NOT-LOADED")), "only courses on the map are linked");

  const i = indexModel(m);
  const lectureView = buildView(i, { focusId: lectureNodeId("L1"), styles: styles2 });
  assert.ok(lectureView.nodes.some((n) => n.id === referenceId("mm") && n.reference), "Math concept is an orange reference in the ML lecture");
  assert.ok(lectureView.links.some((l) => l.source === referenceId("mm") && l.target === "perc" && l.type === "prerequisite"));

  const placed = placeInMajor(m, { id: "dsai", name: { en: "Data Science and AI", ar: "علوم البيانات والذكاء الاصطناعي" } });
  assert.deepEqual(validateModel(placed, styles2), [], "several courses sit under their major");
  const majorView = buildView(indexModel(placed), { focusId: majorNodeId("dsai"), styles: styles2 });
  const courseLink = majorView.links.find((l) => l.type === "prerequisite" && l.source === courseNodeId("MATH") && l.target === courseNodeId("CET351"));
  assert.ok(courseLink, "course-to-course prerequisite at major level");
  assert.equal(courseLink.count, 2, "the catalog prerequisite plus the concept prerequisite");
  const courseView = buildView(indexModel(placed), { focusId: courseNodeId("CET351"), styles: styles2 });
  assert.ok(courseView.nodes.some((n) => n.id === referenceId(courseNodeId("MATH")) && n.reference), "Math shows as a reference course");
});

test("two courses: an import from a course the instructor cannot see stays in the importing course", async () => {
  const { coursesModel } = await import("@/features/knowledge-model/real-data");
  const m = coursesModel([{
    course: { id: "CET351", title: { en: "ML", ar: "ML" } },
    lectures: [lecture("L1", 1, ["p1"])],
    graph: { concepts: [{ id: "x", label: { en: "X", ar: "X" }, evidence_ids: ["ref"], scope: "foundation", imported_from: "HIDDEN" }], edges: [] },
  }]);
  assert.equal(m.nodes.find((n) => n.id === "x")?.parentId, outsideNodeId("CET351"));
  assert.ok(!m.nodes.some((n) => n.id.includes("HIDDEN")));
});

test("lecture files skip references, duplicates and old versions, in lecture-number order", async () => {
  const { lectureFiles } = await import("@/features/knowledge-model/real-data");
  const files = lectureFiles([
    lecture("b", 2, []),
    lecture("ref", null, [], { role: "umbrella" }),
    lecture("a", 1, []),
    lecture("old", 3, [], { current_version: false }),
    lecture("dup", 4, [], { duplicate_of: "a" }),
  ]);
  assert.deepEqual(files.map((m) => m.id), ["a", "b"]);
});

test("real course: a shared sub-concept is one node linked to each of its parents", () => {
  const shared: GraphRelease = {
    release_id: "r-shared",
    concepts: [
      { id: "rec", label: { en: "Recursion", ar: "التعاقب" }, evidence_ids: ["p1a"] },
      { id: "ind", label: { en: "Induction", ar: "الاستقراء" }, evidence_ids: ["p2a"] },
      { id: "base", label: { en: "Base case", ar: "حالة الأساس" }, evidence_ids: ["p1b"] },
    ],
    edges: [
      { from: "base", to: "rec", type: "part_of" },
      { from: "base", to: "ind", type: "part_of" },
    ],
  };
  const m = courseModel({ ...source, graph: shared, confidence: [] });
  assert.equal(m.nodes.filter((n) => n.id === "base").length, 1);
  const parents = m.relationships.filter((r) => r.type === "part_of" && r.from === "base").map((r) => r.to).sort();
  assert.deepEqual(parents, ["ind", "rec"]);
});
