import { test } from "node:test";
import assert from "node:assert/strict";
import { SECTION_TITLES, sectionGroups } from "@/features/student/portal/learning/explanation-sections";
import type { TutorAnswer } from "@/services/api-types";

const answer = (sections: unknown[]): TutorAnswer => ({ answer: { text: "Plain cited answer", locale: "en", sections: sections as never }, citations: ["e1"], refused: null });

test("consecutive steps group into one list; other kinds keep their order", () => {
  const groups = sectionGroups(answer([
    { kind: "key_idea", text: "Idea", evidence_ids: ["e1"] },
    { kind: "step", text: "One", evidence_ids: ["e1"] },
    { kind: "step", text: "Two", evidence_ids: ["e1"] },
    { kind: "example", text: "Example", evidence_ids: ["e1"] },
    { kind: "step", text: "Three", evidence_ids: ["e1"] },
  ]));
  assert.deepEqual(groups.map(group => [group.kind, group.items.map(item => item.text)]), [
    ["key_idea", ["Idea"]], ["step", ["One", "Two"]], ["example", ["Example"]], ["step", ["Three"]],
  ]);
});

test("unknown kinds, empty text and uncited sections are never rendered", () => {
  const groups = sectionGroups(answer([
    { kind: "html", text: "<script>alert(1)</script>", evidence_ids: ["e1"] },
    { kind: "__proto__", text: "x", evidence_ids: ["e1"] },
    { kind: "summary", text: "  ", evidence_ids: ["e1"] },
    { kind: "summary", text: "Uncited", evidence_ids: [] },
    null,
    { kind: "summary", text: "Kept", evidence_ids: ["e1"] },
  ]));
  assert.deepEqual(groups.map(group => group.items[0].text), ["Kept"]);
});

test("no sections means the plain cited answer is shown", () => {
  assert.deepEqual(sectionGroups(answer([])), []);
  assert.deepEqual(sectionGroups({ answer: { text: "t", locale: "ar" } }), []);
  assert.deepEqual(sectionGroups(null), []);
});

test("every section kind has a bilingual heading", () => {
  for (const [en, ar] of Object.values(SECTION_TITLES)) assert.ok(en && ar);
  assert.deepEqual(Object.keys(SECTION_TITLES).sort(), ["common_mistake", "example", "key_idea", "step", "summary"]);
});
