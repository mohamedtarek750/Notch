import assert from "node:assert/strict";
import test from "node:test";
import { failure } from "../src/errors";
import { withTutorConsent } from "../src/tutor-consent";

test("tutor provider operations use current consent on every call", async () => {
  let active = true;
  let providerCalls = 0;
  const verify = async () => active;
  const model = async () => ++providerCalls;

  assert.equal(await withTutorConsent(verify, model), 1);
  active = false;
  await assert.rejects(withTutorConsent(verify, model), error => {
    assert.deepEqual(failure(error), { code: "consent_required", message: "consent_required", retry: false });
    return true;
  });
  assert.equal(providerCalls, 1);
});

test("an unavailable consent check fails before a provider call and can retry", async () => {
  let providerCalls = 0;
  const model = async () => ++providerCalls;
  await assert.rejects(withTutorConsent(async () => { throw Error("unavailable"); }, model), error => {
    assert.deepEqual(failure(error), { code: "consent_unavailable", message: "consent_unavailable", retry: true });
    return true;
  });
  await assert.rejects(withTutorConsent(async () => false, model));
  assert.equal(providerCalls, 0);
});
