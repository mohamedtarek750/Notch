import { test } from "node:test";
import assert from "node:assert/strict";
import type { LearningOverview, ResumeDestination, SessionSummary } from "../services/api-types";
import { latestResume, resumeView } from "../features/student/portal/resume";
import { actionTarget, summaryRows } from "../features/student/portal/learning/session-summary-state";
import { explanationDefaults } from "../features/student/portal/learning/preference-defaults";
import { gapRows, gapText } from "../features/student/dashboard/gap-model";
import { answered, chooseAnswer, steps } from "../features/student/live/onboarding-questions";

const t = (en: string) => en;
const text = (value: { en: string }) => value.en;
const label = (en: string) => ({ en, ar: en });

const available: ResumeDestination = {
  status: "available", lecture_key: "L1", concept_id: "c1", step: "understanding_check", updated_at: "2026-12-06T10:00:00Z",
  lecture_title: "Lecture 1", href: "/student/courses/C/lectures/L1?concept=c1&learning_step=check", release_changed: true,
  concept: { concept_id: "c1", objective_id: "o1", label: label("Recall") },
  intervention: { episode_id: "e1", stage: "remediating", prerequisite: label("Supervised Learning") },
};

test("an available place resumes its own goal and names an interrupted check", () => {
  const view = resumeView(available, t, text);
  assert.equal(view.available, true);
  assert.equal(view.href, available.href);
  assert.equal(view.headline, "Recall · understanding check · Lecture 1");
  assert.match(view.detail ?? "", /prerequisite review on Supervised Learning/);
  assert.match(view.detail ?? "", /updated/);
});

test("an unavailable place explains why and falls back safely", () => {
  const view = resumeView({ status: "unavailable", reason: "concept_unavailable", lecture_key: "L1", concept_id: "gone", step: "explanation", updated_at: "2026-12-06T10:00:00Z", fallback_href: "/student/courses/C/lectures/L1" }, t, text);
  assert.equal(view.available, false);
  assert.equal(view.href, "/student/courses/C/lectures/L1");
  assert.match(view.headline, /no longer in the session/);
});

test("the latest saved place across courses is offered on Home", () => {
  const older = { ...available, updated_at: "2026-12-01T10:00:00Z" };
  assert.equal(latestResume([{ resume: older, id: "a" }, { resume: null, id: "b" }, { resume: available, id: "c" }])?.id, "c");
  assert.equal(latestResume([{ resume: null }]), null);
});

const summary: SessionSummary = {
  lecture: { key: "L1", title: "Lecture 1", session_type: "lecture" }, release_id: "r", total: 4,
  covered: [], assessed: [], mastered: [], not_assessed: [],
  unresolved_gaps: [], pending_reassessment: [], completion: { status: "not_recorded", policy: null },
  recommended_actions: [],
};

test("session summary counts are out of every concept the session teaches", () => {
  const rows = summaryRows(summary, t);
  assert.deepEqual(rows.map(row => [row.key, row.count, row.of]), [["covered", 0, 4], ["assessed", 0, 4], ["mastered", 0, 4], ["not_assessed", 0, 4]]);
});

test("summary actions stay in the lesson except practice", () => {
  const concept = { concept_id: "c1", objective_id: "o1", label: label("Recall"), p_mastery: 0.5, n_evidence: 0, evidence_band: "not_assessed" as const };
  assert.deepEqual(actionTarget({ kind: "check_understanding", concept, prerequisite: null, href: "x" }), { inPage: true, phase: "understanding-check", conceptId: "c1" });
  assert.deepEqual(actionTarget({ kind: "continue_check", concept, prerequisite: null, href: "x" }), { inPage: true, phase: "explanation", conceptId: "c1" });
  assert.deepEqual(actionTarget({ kind: "practice", concept, prerequisite: null, href: "/p" }), { inPage: false, href: "/p" });
});

test("saved answers set lesson defaults", () => {
  assert.deepEqual(explanationDefaults(null), { detail: "standard", language: "" });
  assert.deepEqual(explanationDefaults({ explanation_detail: "short", learning_language: "arabic_technical" }), { detail: "brief", language: "ar" });
  assert.deepEqual(explanationDefaults({ explanation_detail: "depends", learning_language: "mixed" }), { detail: "standard", language: "" });
});

test("dashboard gaps: checks and developing concepts only, each state labelled differently", () => {
  const gap = (status: "suspected" | "confirmed" | "pending_reassessment") => ({ episode_id: status, status, stage: "closed" as const, open: false, updated_at: "", href: "/h",
    target: { concept_id: "t", objective_id: "ot", label: label("Recall"), evidence_band: "not_assessed" as const },
    prerequisite: { concept_id: "p", objective_id: "op", label: label("Learning"), evidence_band: "developing" as const } });
  const overview = { summary: { mastery: { value: null, assessed_concepts: 0 }, mastered_concepts: 0, coverage: { assessed: 0, total: 0, ratio: null } },
    courses: [{ course_id: "C", title: label("Course"), published: true, release_id: "r", bands: { mastered: 0, developing: 1, insufficient_evidence: 0, not_assessed: 3 }, total: 4, lectures: [],
      focus: [{ concept_id: "w", objective_id: "ow", label: label("Weak"), evidence_band: "developing" as const, n_evidence: 3 }],
      gaps: [gap("suspected"), gap("pending_reassessment"), gap("confirmed")] }] } as LearningOverview;
  const rows = gapRows(overview);
  assert.deepEqual(rows.map(row => row.kind), ["suspected", "pending_reassessment", "confirmed", "weakness"]);
  const labels = rows.map(row => gapText(row, t).label);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(gapText(rows[2], t).tone, "rose");
  assert.equal(rows[3].href, "/student/courses/C/practice?objective=ow");
});

test("settings reuse the onboarding answer rules", () => {
  const question = steps[1].questions[0];
  const auto = chooseAnswer({ presentations: ["worked_examples"] }, question, "automatic");
  assert.deepEqual(auto.presentations, ["automatic"]);
  assert.deepEqual(chooseAnswer(auto, question, "short_summaries").presentations, ["short_summaries"]);
  assert.equal(answered({ presentations: [] }, [question]), false);
});
