import { test } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_MAJOR_ID, SAMPLE_MODEL } from "@/features/knowledge-model/sample-data";
import {
  buildView,
  conceptDetails,
  courseDetails,
  indexModel,
  lectureDetails,
  neighbourhood,
  referenceId,
  validateModel,
  type View,
} from "@/features/knowledge-model/model";
import { RELATION_STYLES, legendItems, type RelationStyle } from "@/features/knowledge-model/relations";
import { layoutForView, overlaps } from "@/features/knowledge-model/layout";
import type { KnowledgeModel } from "@/features/knowledge-model/types";

const idx = indexModel(SAMPLE_MODEL);
const ids = (v: View) => v.nodes.map((n) => n.id).sort();
const link = (v: View, source: string, target: string, type = "prerequisite") =>
  v.links.find(
    (l) =>
      l.type === type &&
      ((l.source === source && l.target === target) || (!l.directed && l.source === target && l.target === source)),
  );

test("sample data is valid and complete", () => {
  assert.deepEqual(validateModel(SAMPLE_MODEL), []);
  const concepts = SAMPLE_MODEL.nodes.filter((n) => n.level === "concept");
  assert.equal(concepts.length, 21);
  for (const c of concepts) {
    assert.match(c.name.ar, /[؀-ۿ]/, `${c.id} Arabic name`);
    assert.ok(c.definition?.en.trim(), `${c.id} English definition`);
    assert.match(c.definition?.ar ?? "", /[؀-ۿ]/, `${c.id} Arabic definition`);
  }
  for (const n of SAMPLE_MODEL.nodes) assert.ok(!("x" in n) && !("position" in n), "no layout in data");
});

test("major level shows the major, its courses and summed cross-course links", () => {
  const v = buildView(idx, { focusId: SAMPLE_MAJOR_ID });
  assert.deepEqual(ids(v), ["course-math", "course-ml", "course-programming", SAMPLE_MAJOR_ID].sort());
  assert.equal(v.tree.length, 3);
  assert.ok(v.nodes.every((n) => !n.reference));
  const mathToMl = link(v, "course-math", "course-ml");
  assert.ok(mathToMl);
  assert.equal(mathToMl.count, 3);
  assert.ok(link(v, "course-programming", "course-ml"));
  assert.equal(link(v, "course-ml", "course-math"), undefined, "prerequisite points prerequisite -> dependent");
});

test("course level draws other courses' lectures as reference nodes, never copies", () => {
  const before = SAMPLE_MODEL.nodes.length;
  const v = buildView(idx, { focusId: "course-ml" });
  const refs = v.nodes.filter((n) => n.reference).map((n) => n.nodeId).sort();
  assert.deepEqual(refs, ["lec-data-handling", "lec-linear-algebra", "lec-probability"]);
  for (const r of v.nodes.filter((n) => n.reference)) {
    assert.equal(r.id, referenceId(r.nodeId));
    assert.ok(idx.byId.has(r.nodeId), "reference points at the real item");
  }
  assert.equal(SAMPLE_MODEL.nodes.length, before);
  const crossing = link(v, referenceId("lec-linear-algebra"), "lec-neural-networks");
  assert.ok(crossing?.reference);
  assert.ok(link(v, "lec-ml-intro", "lec-supervised"));
  assert.equal(new Set(v.nodes.map((n) => n.id)).size, v.nodes.length);
});

test("lecture level shows concepts, in-lecture links and outside concepts as references", () => {
  const v = buildView(idx, { focusId: "lec-neural-networks" });
  assert.ok(link(v, "c-perceptron", "c-backpropagation"));
  assert.ok(link(v, referenceId("c-matrix-multiplication"), "c-perceptron")?.reference);
  assert.ok(link(v, referenceId("c-regression"), "c-gradient-descent")?.reference);
  assert.equal(v.nodes.filter((n) => n.reference).length, 2);
});

test("concept level shows direct neighbours; outside the lecture they are references", () => {
  const v = buildView(idx, { focusId: "c-classification" });
  assert.deepEqual(ids(v), ["c-classification", "c-model-evaluation", "c-regression", referenceId("c-conditional-probability"), referenceId("c-training-data")].sort());
  const rel = v.links.find((l) => l.type === "related");
  assert.ok(rel && !rel.directed);
});

test("expanding an item adds its children under it", () => {
  const v = buildView(idx, { focusId: "course-ml", expanded: new Set(["lec-supervised"]) });
  const kids = v.nodes.filter((n) => n.parentId === "lec-supervised").map((n) => n.id);
  assert.deepEqual(kids, ["c-regression", "c-classification", "c-model-evaluation"]);
  assert.ok(v.nodes.find((n) => n.id === "lec-supervised")?.expanded);
  assert.ok(link(v, "c-regression", "c-classification", "related"));
  assert.ok(link(v, "lec-ml-intro", "c-classification"), "links land on the deepest visible item");
});

test("a new relationship type needs only a registry entry", () => {
  const extended: Record<string, RelationStyle> = {
    ...RELATION_STYLES,
    extends: {
      label: { en: "Extends", ar: "يوسّع" },
      color: "var(--km-extends)",
      directed: true,
      layered: false,
      incoming: { en: "Extends", ar: "يوسّع" },
      outgoing: { en: "Extended by", ar: "يوسّعه" },
    },
  };
  const model: KnowledgeModel = {
    nodes: SAMPLE_MODEL.nodes,
    relationships: [...SAMPLE_MODEL.relationships, { id: "x1", type: "extends", from: "c-regression", to: "c-classification" }],
  };
  assert.deepEqual(validateModel(model, extended), []);
  const i = indexModel(model);
  assert.ok(link(buildView(i, { focusId: "lec-supervised", styles: extended }), "c-regression", "c-classification", "extends"));
  assert.ok(legendItems(extended).some((l) => l.key === "extends"));
  const d = conceptDetails(i, "c-classification", extended);
  assert.deepEqual(d?.relations.find((g) => g.type === "extends")?.incoming.map((n) => n.id), ["c-regression"]);
  assert.deepEqual(validateModel(model), ["unknown relationship type extends"]);
});

test("neighbourhood covers the selected node's links and their ends", () => {
  const v = buildView(idx, { focusId: "lec-supervised" });
  const n = neighbourhood(v, "c-model-evaluation");
  assert.ok(n.nodes.has("c-regression") && n.nodes.has("c-classification"));
  assert.ok(n.nodes.has(referenceId("c-distributions")));
  assert.ok(!n.nodes.has(referenceId("c-training-data")));
});

test("details for concept, lecture and course", () => {
  const c = conceptDetails(idx, "c-classification")!;
  assert.equal(c.lecture?.id, "lec-supervised");
  assert.equal(c.course?.id, "course-ml");
  const pre = c.relations.find((g) => g.type === "prerequisite")!;
  assert.deepEqual(pre.incoming.map((n) => n.id).sort(), ["c-conditional-probability", "c-training-data"]);
  assert.deepEqual(pre.outgoing.map((n) => n.id), ["c-model-evaluation"]);
  assert.deepEqual(c.relations.find((g) => g.type === "related")!.outgoing.map((n) => n.id), ["c-regression"]);

  const l = lectureDetails(idx, "lec-neural-networks")!;
  assert.equal(l.course?.id, "course-ml");
  assert.equal(l.concepts.length, 3);
  assert.deepEqual(l.references.map((r) => r.outside.id).sort(), ["c-matrix-multiplication", "c-regression"]);
  assert.deepEqual(l.related.map((r) => r.node.id).sort(), ["lec-linear-algebra", "lec-supervised"]);

  const k = courseDetails(idx, "course-ml")!;
  assert.equal(k.major?.id, SAMPLE_MAJOR_ID);
  assert.equal(k.lectures.length, 3);
  const math = k.crossCourse.find((x) => x.node.id === "course-math")!;
  assert.equal(math.incoming, 3);
  assert.equal(math.outgoing, 0);
});

test("layout never overlaps nodes, in every view, both languages, collapsed and expanded", () => {
  const layered = (t: string) => RELATION_STYLES[t]?.layered ?? false;
  const allOpen = new Set(SAMPLE_MODEL.nodes.map((n) => n.id));
  for (const focus of SAMPLE_MODEL.nodes) {
    for (const expanded of [new Set<string>(), allOpen]) {
      for (const lang of ["en", "ar"] as const) {
        const v = buildView(idx, { focusId: focus.id, expanded });
        const rects = layoutForView(idx, v, lang, layered);
        assert.equal(rects.size, v.nodes.length);
        const list = [...rects.entries()];
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++)
            assert.ok(!overlaps(list[i][1], list[j][1], 8), `${focus.id} ${lang}: ${list[i][0]} overlaps ${list[j][0]}`);
      }
    }
  }
});

test("no line passes through a node card, in every view, both languages, collapsed and expanded", async () => {
  const { routeEdges, routeTree } = await import("@/features/knowledge-model/routing");
  const layered = (t: string) => RELATION_STYLES[t]?.layered ?? false;
  const allOpen = new Set(SAMPLE_MODEL.nodes.map((n) => n.id));
  const blocked: string[] = [];
  for (const focus of SAMPLE_MODEL.nodes) {
    for (const expanded of [new Set<string>(), allOpen]) {
      for (const lang of ["en", "ar"] as const) {
        const v = buildView(idx, { focusId: focus.id, expanded });
        const rects = layoutForView(idx, v, lang, layered);
        const routes = new Map([...routeTree(rects, v.tree, lang === "ar" ? "right" : "left"), ...routeEdges(rects, v.links)]);
        assert.equal(routes.size, v.tree.length + v.links.length);
        for (const r of routes.values()) if (!r.clear) blocked.push(`${focus.id}${expanded.size ? "+open" : ""} ${lang}: ${r.id}`);
      }
    }
  }
  assert.deepEqual(blocked, []);
});
