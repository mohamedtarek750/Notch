import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blankForm, cairoLocalToIso, formOf, isoToCairoLocal, problems, toInput, withKind,
} from "@/features/instructor/coursework/live-activity-model";
import type { Activity } from "@/services/api-types";

test("Cairo wall time converts to UTC in winter and in summer time", () => {
  assert.equal(cairoLocalToIso("2026-12-08T10:00"), "2026-12-08T08:00:00.000Z");
  assert.equal(cairoLocalToIso("2026-07-15T10:00"), "2026-07-15T07:00:00.000Z");
  assert.equal(isoToCairoLocal("2026-12-08T08:00:00Z"), "2026-12-08T10:00");
  assert.equal(isoToCairoLocal("2026-12-31T22:30:00Z"), "2027-01-01T00:30");
  assert.equal(isoToCairoLocal(null), "");
  for (const local of ["2026-01-01T00:00", "2026-05-20T23:59", "2026-10-10T12:00"]) assert.equal(isoToCairoLocal(cairoLocalToIso(local)), local);
});

test("a new kind keeps an allowed delivery and takes its default assistance", () => {
  const quiz = withKind(blankForm(), "quiz");
  assert.deepEqual([quiz.delivery, quiz.assistance], ["online_attempt", "strict"]);
  const offline = withKind({ ...blankForm(), delivery: "offline" }, "exam");
  assert.deepEqual([offline.delivery, offline.assistance], ["offline", "strict"]);
});

test("the form refuses what the server refuses", () => {
  assert.deepEqual(problems(blankForm()), ["title", "due"]);
  const base = { ...blankForm(), titleEn: "A", titleAr: "أ", due: "2026-12-08T10:00" };
  assert.deepEqual(problems(base), []);
  assert.deepEqual(problems({ ...base, opens: "2026-12-09T10:00", closes: "2026-12-07T10:00" }), ["opens_after_due", "closes_before_due"]);
  const quiz = withKind(base, "quiz");
  assert.deepEqual(problems({ ...quiz, timeLimit: "601", attemptLimit: "0" }), ["time_limit", "attempt_limit"]);
});

test("the request keeps online settings only for online attempts and never changes a published kind", () => {
  const form = { ...withKind(blankForm(), "quiz"), titleEn: " Quiz ", titleAr: "اختبار", due: "2026-12-08T10:00", timeLimit: "30" };
  const input = toInput(form);
  assert.equal(input.kind, "quiz");
  assert.deepEqual(input.title, { en: "Quiz", ar: "اختبار" });
  assert.deepEqual([input.time_limit_minutes, input.attempt_limit, input.navigation, input.exam_type], [30, 1, "free", null]);
  assert.equal(input.due_at, "2026-12-08T08:00:00.000Z");
  assert.equal(input.closes_at, null);
  const file = toInput({ ...form, kind: "assignment", delivery: "file_submission", allowResubmission: true }, true);
  assert.ok(!("kind" in file) && !("delivery" in file));
  assert.deepEqual([file.time_limit_minutes, file.attempt_limit, file.navigation, file.allow_resubmission], [null, null, null, true]);
});

test("an activity from the server fills the form in Cairo time", () => {
  const activity = {
    id: "1", course_id: "C", kind: "exam", exam_type: "midterm", delivery: "offline", title: { en: "Mid", ar: "منتصف" },
    instructions: { en: "", ar: "" }, status: "published", published_at: null, opens_at: null, due_at: "2026-12-14T08:00:00Z",
    closes_at: null, time_limit_minutes: null, attempt_limit: null, navigation: null, allow_resubmission: false,
    assistance_mode: "strict", assistance_scope: "course", approved_resources: [], answer_release: "never", session_key: null,
    policy_version: 1, created_at: "", updated_at: "",
  } satisfies Activity;
  const form = formOf(activity);
  assert.deepEqual([form.kind, form.examType, form.due, form.attemptLimit], ["exam", "midterm", "2026-12-14T10:00", "1"]);
  assert.equal(toInput(form, true).exam_type, "midterm");
});
