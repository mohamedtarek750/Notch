import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { finishExternalRequest, reserveExternalRequest, trackedExternalRequest } from "../../reference/tilwa/src/server/controlled-budget";
import { controlledKinds, controlledStage } from "../src/worker";

function setup(academic: number, teaching: number) {
  const dir = mkdtempSync(join(tmpdir(), "notch-budget-"));
  const path = join(dir, "ledger.json");
  writeFileSync(path, JSON.stringify({ academic: { limit: academic, entries: [] }, teaching: { limit: teaching, entries: [] } }));
  const prior = [process.env.NOTCH_CONTROLLED_BUDGET_FILE, process.env.NOTCH_CONTROLLED_STAGE, process.env.NOTCH_GEMINI_SINGLE_ATTEMPT];
  process.env.NOTCH_CONTROLLED_BUDGET_FILE = path;
  process.env.NOTCH_CONTROLLED_STAGE = "academic";
  process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = "1";
  return { path, read: () => JSON.parse(readFileSync(path, "utf8")), restore: () => {
    const names = ["NOTCH_CONTROLLED_BUDGET_FILE", "NOTCH_CONTROLLED_STAGE", "NOTCH_GEMINI_SINGLE_ATTEMPT"] as const;
    names.forEach((name, i) => { if (prior[i] === undefined) delete process.env[name]; else process.env[name] = prior[i]; });
  } };
}

test("counts failed OCR attempts and stops before an exhausted request", async () => {
  const state = setup(1, 0);
  try {
    await assert.rejects(trackedExternalRequest("ocr", "test", async () => { throw new Error("provider_failure"); }), /provider_failure/);
    assert.equal(state.read().academic.entries[0].status, "failed");
    let called = false;
    await assert.rejects(trackedExternalRequest("ocr", "test", async () => { called = true; return {}; }), /controlled_budget_exhausted/);
    assert.equal(called, false);
  } finally { state.restore(); }
});

test("counts each embedding batch and records available token metadata", async () => {
  const state = setup(2, 1);
  try {
    await trackedExternalRequest("embedding-document", "embed-test", async () => ({ usageMetadata: { promptTokenCount: 7, totalTokenCount: 7 } }));
    await trackedExternalRequest("generation-propose", "model-test", async () => ({ usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 4, totalTokenCount: 15 } }));
    assert.deepEqual(state.read().academic.entries.map((item: { kind: string }) => item.kind), ["embedding-document", "generation-propose"]);
    assert.equal(state.read().academic.entries[1].outputTokens, 4);
    assert.throws(() => reserveExternalRequest("embedding-document", "embed-test"), /controlled_budget_exhausted/);
  } finally { state.restore(); }
});

test("teaching and academic ledgers stay separate, and stage mismatches fail closed", () => {
  const state = setup(1, 1);
  try {
    assert.throws(() => reserveExternalRequest("generation-tutor", "model"), /controlled_budget_stage_mismatch/);
    const academic = reserveExternalRequest("generation-propose", "model")!;
    finishExternalRequest(academic, "succeeded");
    process.env.NOTCH_CONTROLLED_STAGE = "teaching";
    assert.throws(() => reserveExternalRequest("ocr", "model"), /controlled_budget_stage_mismatch/);
    const teaching = reserveExternalRequest("generation-tutor", "model")!;
    finishExternalRequest(teaching, "succeeded");
    assert.equal(state.read().academic.entries.length, 1);
    assert.equal(state.read().teaching.entries.length, 1);
  } finally { state.restore(); }
});

test("controlled worker refuses to touch the queue without a valid ledger configuration", () => {
  const previous = process.env.NOTCH_CONTROLLED_BUDGET_FILE;
  delete process.env.NOTCH_CONTROLLED_BUDGET_FILE;
  try { assert.throws(() => controlledStage(), /controlled_budget_configuration_required/); }
  finally { if (previous === undefined) delete process.env.NOTCH_CONTROLLED_BUDGET_FILE; else process.env.NOTCH_CONTROLLED_BUDGET_FILE = previous; }
});

test("controlled queue lanes exclude the other stage's jobs", () => {
  assert.deepEqual(controlledKinds("teaching"), ["tutor_answer"]);
  assert.ok(!controlledKinds("academic").includes("tutor_answer"));
  assert.ok(controlledKinds("academic").includes("material_import"));
});
