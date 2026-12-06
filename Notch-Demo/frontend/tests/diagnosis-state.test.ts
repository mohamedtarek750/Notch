import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnosisView, episodeClient } from "@/features/student/portal/learning/diagnosis-state";
import type { DiagnosisEpisode } from "@/services/api-types";

const state = (id: string) => ({ concept_id: id, objective_id: `c:${id}`, label: { en: id, ar: id }, p_mastery: 0.3, n_evidence: 3, evidence_band: "developing" as const });
const episode = (over: Partial<DiagnosisEpisode> = {}): DiagnosisEpisode => ({
  id: "e1", target: state("T"), prerequisite: state("B"), parent_id: null, depth: 1, trigger: "proactive", stage: "diagnosing",
  outcome: null, reassessment: null, exit_reason: null, answers: { diagnosing: 0, remediating: 0, reassessing: 0 },
  nested_candidates: [], policy_version: "d43-provisional-1", created_at: "2026-12-06T00:00:00Z", closed_at: null, ...over,
});

test("a check can only be evaluated after an answer in its current stage", () => {
  assert.equal(diagnosisView(episode()).canEvaluate, false);
  assert.equal(diagnosisView(episode({ answers: { diagnosing: 1, remediating: 0, reassessing: 0 } })).canEvaluate, true);
  assert.equal(diagnosisView(episode({ stage: "reassessing", answers: { diagnosing: 1, remediating: 2, reassessing: 0 } })).canEvaluate, false);
  assert.deepEqual(diagnosisView(episode()).controls, ["practice", "evaluate", "exit"]);
});

test("remediation offers practice and a recheck but never a result", () => {
  const view = diagnosisView(episode({ stage: "remediating", outcome: "confirmed" }));
  assert.deepEqual(view.controls, ["practice", "reassess", "exit"]);
  assert.match(view.headline[0], /Gap confirmed in B/);
  assert.match(diagnosisView(episode({ stage: "remediating", outcome: "confirmed", reassessment: "not_cleared" })).headline[0], /Not cleared yet/);
});

test("closed checks name exits and missing evidence separately and never claim a gap", () => {
  const closed = (over: Partial<DiagnosisEpisode>) => diagnosisView(episode({ stage: "closed", closed_at: "x", ...over }));
  assert.match(closed({ outcome: "inconclusive" }).headline[0], /Not enough evidence/);
  assert.match(closed({ exit_reason: "learner_exit" }).headline[0], /You left the check/);
  assert.match(closed({ exit_reason: "release_changed" }).headline[0], /course was updated/);
  assert.match(closed({ outcome: "cleared" }).headline[0], /No gap found/);
  assert.match(closed({ outcome: "confirmed", reassessment: "cleared" }).headline[0], /Gap cleared/);
  assert.match(closed({ outcome: "confirmed", exit_reason: "learner_exit" }).headline[0], /gap in B is still open/);
  for (const over of [{ outcome: "inconclusive" as const }, { exit_reason: "learner_exit" as const }]) {
    assert.doesNotMatch(closed(over).headline[0], /confirmed/i);
    assert.deepEqual(closed(over).controls, ["return"]);
  }
});

test("episode practice asks the episode for items and keeps grading and hints unchanged", async () => {
  const calls: string[] = [];
  const client = episodeClient("e1", {
    diagnosisPractice: async (course, id) => { calls.push(`practice ${course} ${id}`); return { delivery_id: "d" } as never; },
    attempt: async () => ({}) as never,
    hint: async () => ({}) as never,
  });
  await client.next("CET351");
  assert.deepEqual(calls, ["practice CET351 e1"]);
});
