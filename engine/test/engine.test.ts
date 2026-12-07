import assert from "node:assert/strict";
import { test } from "node:test";
import { failure } from "../src/errors";
import { FakeModel, createModelClient, useEverywhere } from "../src/model";
import { OpenAIGateway } from "../src/openai";
import { AppError, GeminiGateway, SourceError, geminiGenerationAttempts, geminiHttpOptions } from "../src/reference";
import { KINDS, errors, load } from "../src/schemas";
import { shouldRetryJob } from "../src/worker";

test("every kind has payload and result schemas", () => {
  for (const kind of KINDS)
    for (const part of ["payload", "result"] as const) assert.equal(typeof load(kind, part), "object");
});

test("validator agrees with the Django side on the contract rules", () => {
  const result = load("prerequisite_extract", "result");
  const good = { proposal_id: "p1", quality: { extracted: 0, dropped: [{ reason: "uncited_concept" }] }, tokens: 5 };
  assert.deepEqual(errors(good, result), []);
  for (const bad of [{ ...good, tokens: -1 }, { ...good, tokens: 1.5 }, { ...good, extra: 1 }, { ...good, quality: { extracted: 1 } }])
    assert.notDeepEqual(errors(bad, result), []);
  const draft = load("question_draft", "payload").properties.settings.properties.kinds.properties.open;
  assert.notDeepEqual(errors(1, draft), []); // D18: open must stay 0
  const build = load("build_request", "payload");
  assert.deepEqual(errors({ action: "recheck-lecture", lecture_id: "l1", locale: "ar" }, build), []);
  assert.notDeepEqual(errors({ action: "create", lecture_id: "l1", locale: "ar" }, build), []);
});

test("reference errors map to contract failure codes without error text", () => {
  assert.deepEqual(failure(new SourceError("rate_limited", 429)), { code: "budget_exceeded", message: "rate_limited", retry: false });
  assert.deepEqual(failure(new SourceError("provider_busy", 503)), { code: "provider_unavailable", message: "provider_busy", retry: true });
  assert.equal(failure(new SourceError("insufficient_evidence", 422)).code, "evidence_missing");
  assert.equal(failure(new AppError(403, "COURSE_FORBIDDEN")).code, "forbidden");
  assert.equal(failure(new Error("secret document text")).message, "Error");
});

test("LLM_PROVIDER picks the adapter and the fake reaches every reference call site", async () => {
  assert.throws(() => createModelClient("other"));
  assert.ok(createModelClient() instanceof GeminiGateway); // D30 default
  assert.ok(createModelClient("openai") instanceof OpenAIGateway);
  const fake = createModelClient("fake");
  assert.ok(fake instanceof FakeModel);
  useEverywhere(fake);
  // drainCourse -> extractStep builds `new GeminiGateway()` itself: it must answer from the fake.
  const answer = await new GeminiGateway().generate({
    operation: "propose", system: "", schema: {}, payload: { evidence: [{ id: "ev-1" }] },
  });
  assert.equal((answer.value as any).concepts[0].evidenceIds[0], "ev-1");
  await assert.rejects(fake.generate({ operation: "tutor", system: "", schema: {}, payload: {} }), /provider_unconfigured/);
});

test("controlled Gemini mode allows one request and no model fallback", () => {
  const previous = process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
  try {
    process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = "1";
    assert.deepEqual(geminiHttpOptions(45000), { timeout: 45000, retryOptions: { attempts: 1 } });
    for (const operation of ["tutor", "propose", "generate"] as const)
      for (const thorough of [false, true]) {
        const request = { operation, system: "", schema: {}, payload: {}, thorough };
        const guarded = geminiGenerationAttempts(request, "gemini-3.5-flash-lite", "gemini-3.5-flash");
        assert.equal(guarded.plan.length, 1);
        assert.equal(guarded.plan[0].wait, 0);
        assert.equal(guarded.fallbackModel, undefined);
      }
    delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    assert.deepEqual(geminiHttpOptions(45000), { timeout: 45000 });
    const ordinary = geminiGenerationAttempts(
      { operation: "generate", system: "", schema: {}, payload: {} },
      "gemini-3.5-flash-lite", "gemini-3.5-flash",
    );
    assert.ok(ordinary.plan.length > 1);
    assert.equal(ordinary.fallbackModel, "gemini-3.5-flash-lite");
    const tutor = (model: string, question: string) => geminiGenerationAttempts(
      { operation: "tutor", system: "", schema: {}, payload: {} }, model, question).fallbackModel;
    assert.equal(tutor("gemini-3.5-flash-lite", "gemini-3.5-flash"), "gemini-3.5-flash");
    assert.equal(tutor("gemini-3.5-flash-lite", "gemini-3.5-flash-lite"), undefined);
    assert.equal(geminiGenerationAttempts(
      { operation: "propose", system: "", schema: {}, payload: {} }, "gemini-3.5-flash-lite", "gemini-3.5-flash",
    ).fallbackModel, undefined);
  } finally {
    if (previous === undefined) delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    else process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = previous;
  }
});

test("controlled Gemini jobs do not requeue after provider failure", () => {
  const provider = process.env.LLM_PROVIDER;
  const guard = process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
  try {
    process.env.LLM_PROVIDER = "gemini";
    process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = "1";
    assert.equal(shouldRetryJob(true, false, 0), false);
    delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    assert.equal(shouldRetryJob(true, false, 0), true);
  } finally {
    if (provider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = provider;
    if (guard === undefined) delete process.env.NOTCH_GEMINI_SINGLE_ATTEMPT;
    else process.env.NOTCH_GEMINI_SINGLE_ATTEMPT = guard;
  }
});

test("openai adapter: structured JSON request, tokens, error mapping; stubbed fetch only", async (t) => {
  const request = { operation: "generate" as const, system: "S", schema: { type: "object" }, payload: { q: 1 } };
  const calls: { url: string; body: any; auth: string }[] = [];
  let reply = new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { total_tokens: 42 } }));
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).authorization });
    return reply;
  });
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(new OpenAIGateway().generate(request), /provider_unconfigured/);
  assert.equal(calls.length, 0);
  Object.assign(process.env, { OPENAI_API_KEY: "test-key", OPENAI_MODEL: "m-main", OPENAI_QUESTION_MODEL: "m-questions" });
  t.after(() => ["OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_QUESTION_MODEL"].forEach((k) => delete process.env[k]));
  const gateway = new OpenAIGateway();
  assert.deepEqual(await gateway.generate(request), { value: { ok: true }, tokens: 42 });
  assert.equal(calls[0].body.model, "m-questions"); // question drafting uses the question model
  assert.deepEqual(calls[0].body.response_format.json_schema.schema, { type: "object" });
  assert.equal(calls[0].body.messages[1].content, '{"q":1}');
  assert.equal(calls[0].auth, "Bearer test-key");
  reply = new Response("{}", { status: 429 });
  await assert.rejects(gateway.generate({ ...request, operation: "propose" }), /provider_quota/);
  assert.equal(calls[1].body.model, "m-main");
  reply = new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }));
  await assert.rejects(gateway.generate(request), /invalid_output/);
  assert.equal(gateway.embed, undefined); // D30: no Gemini key, so embeddings are off, not switched
});

test("D23 guard finds denied keys at any depth, case-insensitively", async () => {
  const { deniedKeys } = await import("../src/guard");
  assert.deepEqual(deniedKeys({ item: { stem: { en: "x" }, options: [{ id: "a", UserId: "u" }] }, elapsedMs: 3 }), [
    "$.item.options[0].UserId",
    "$.elapsedMs",
  ]);
  assert.deepEqual(deniedKeys({ item: { key: "a", answer: "b", feedback: {} } }), []);
});

test("tutor answers have their own lane so they never wait behind bank or build runs", async () => {
  const { INTERACTIVE_KINDS } = await import("../src/worker");
  assert.deepEqual([...INTERACTIVE_KINDS], ["tutor_answer"]);
  for (const kind of INTERACTIVE_KINDS) assert.ok(KINDS.includes(kind));
});
