import assert from "node:assert/strict";
import { test } from "node:test";
import { errors, load } from "../src/schemas";
import { MAX_SECTIONS, MAX_SECTION_TEXT, detailInstruction, structuredSchema, validateSections } from "../src/tutor-sections";

const AUTHORIZED = new Set(["e1", "e2"]);
const section = (over: Record<string, unknown> = {}) => ({ kind: "key_idea", text: "Recall is TP over actual positives.", evidenceIds: ["e1"], ...over });

test("Phase 4: valid cited sections are kept, trimmed and de-duplicated", () => {
  const out = validateSections([section({ text: "  idea  ", evidenceIds: ["e1", "e1"] }), section({ kind: "step", evidenceIds: ["e2"] })], AUTHORIZED);
  assert.deepEqual(out, [
    { kind: "key_idea", text: "idea", evidenceIds: ["e1"] },
    { kind: "step", text: "Recall is TP over actual positives.", evidenceIds: ["e2"] },
  ]);
});

test("Phase 4: any unknown kind, uncited or foreign citation drops every section (no invented grounding)", () => {
  for (const bad of [
    section({ kind: "html" }),
    section({ kind: "script" }),
    section({ evidenceIds: [] }),
    section({ evidenceIds: ["not-given"] }),
    section({ evidenceIds: [1] }),
    section({ text: "   " }),
    section({ text: "x".repeat(MAX_SECTION_TEXT + 1) }),
    section({ text: 5 }),
    "text",
    null,
  ]) {
    assert.equal(validateSections([section(), bad], AUTHORIZED), null, JSON.stringify(bad));
  }
  assert.equal(validateSections([], AUTHORIZED), null);
  assert.equal(validateSections(undefined, AUTHORIZED), null);
  assert.equal(validateSections(Array.from({ length: MAX_SECTIONS + 1 }, () => section()), AUTHORIZED), null);
});

test("Phase 4: detail is an instruction only, unknown values fall back to standard", () => {
  assert.notEqual(detailInstruction("brief"), detailInstruction("detailed"));
  assert.equal(detailInstruction("unknown"), detailInstruction("standard"));
  assert.equal(detailInstruction(undefined), detailInstruction("standard"));
});

test("Phase 4: the structured schema adds required sections without changing the base", () => {
  const base = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] };
  const out = structuredSchema(base);
  assert.deepEqual(out.required, ["answer", "sections"]);
  assert.ok("sections" in out.properties);
  assert.deepEqual(base.required, ["answer"]);
});

test("Phase 4: job schemas accept detail, structured and cited sections only", () => {
  const payload = load("tutor_answer", "payload");
  const base = { locale: "en", question: "q", strictness: "hints-then-answer", course_ids: ["CET351"], mastery_context: [], preferences: { presentation: "short" } };
  assert.deepEqual(errors({ ...base, detail: "brief", structured: true }, payload), []);
  assert.notDeepEqual(errors({ ...base, detail: "huge" }, payload), []);
  const result = load("tutor_answer", "result");
  const answer = (sections: unknown) => ({ answer: { text: "t", locale: "en", sections }, citations: ["e1"], refused: null, tokens: 1 });
  assert.deepEqual(errors(answer([{ kind: "step", text: "t", evidence_ids: ["e1"] }]), result), []);
  assert.notDeepEqual(errors(answer([{ kind: "step", text: "t", evidence_ids: [] }]), result), []);
  assert.notDeepEqual(errors(answer([{ kind: "html", text: "t", evidence_ids: ["e1"] }]), result), []);
  assert.notDeepEqual(errors(answer([{ kind: "step", text: "t", evidence_ids: ["e1"], html: "<b>" }]), result), []);
  assert.deepEqual(errors({ answer: { text: "t", locale: "en" }, citations: [], refused: null, tokens: 0 }, result), []);
});
