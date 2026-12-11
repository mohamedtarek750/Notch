import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, FOCUS_CLOSED, layoutKey, openPanels, parseLayout, togglePanel } from "../features/student/portal/learning/studio-layout";
import { STATE_LABELS, revealedPrimitives, statusText, shownSegment, timelineEntries } from "../features/student/portal/learning/teaching-timeline";
import type { TeachingSession } from "../services/api-types";

test("a saved layout is read per learner and anything malformed falls back to both panels open", () => {
  assert.notEqual(layoutKey("a"), layoutKey("b"));
  assert.deepEqual(parseLayout(null), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout("not json"), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout("[true]"), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout("null"), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout(JSON.stringify({ roadmapCollapsed: "yes", supportCollapsed: 1 })), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout(JSON.stringify({ roadmapCollapsed: true, supportCollapsed: false, extra: 1 })), { roadmapCollapsed: true, supportCollapsed: false });
});

test("outside Focus Mode a toggle is saved and each panel collapses independently", () => {
  let saved = DEFAULT_LAYOUT;
  assert.deepEqual(openPanels(saved, false, FOCUS_CLOSED), { roadmap: true, support: true });
  ({ saved } = togglePanel(saved, false, FOCUS_CLOSED, "roadmap"));
  assert.deepEqual(openPanels(saved, false, FOCUS_CLOSED), { roadmap: false, support: true });
  ({ saved } = togglePanel(saved, false, FOCUS_CLOSED, "support"));
  assert.deepEqual(openPanels(saved, false, FOCUS_CLOSED), { roadmap: false, support: false });
  ({ saved } = togglePanel(saved, false, FOCUS_CLOSED, "roadmap"));
  assert.deepEqual(saved, { roadmapCollapsed: false, supportCollapsed: true });
});

test("Focus Mode hides both panels, opens the tutor on request and never changes the saved layout", () => {
  const saved = { roadmapCollapsed: false, supportCollapsed: false };
  assert.deepEqual(openPanels(saved, true, FOCUS_CLOSED), { roadmap: false, support: false });
  const next = togglePanel(saved, true, FOCUS_CLOSED, "support");
  assert.equal(next.saved, saved, "a Focus Mode toggle is temporary");
  assert.deepEqual(openPanels(next.saved, true, next.inFocus), { roadmap: false, support: true });
  // Leaving Focus Mode restores the learner's saved layout.
  assert.deepEqual(openPanels(next.saved, false, next.inFocus), { roadmap: true, support: true });
});

const turns: TeachingSession["turns"] = [
  { role: "teacher", kind: "introduction", text: "First", strategy: "direct" },
  { role: "student", kind: "ask", text: "Why?" },
  { role: "teacher", kind: "ask", text: "Because" },
  { role: "system", kind: "unavailable", text: "Unavailable" },
  { role: "teacher", kind: "future_kind", text: "Latest" },
];

test("the timeline lists teacher segments in order with what prompted each one", () => {
  const entries = timelineEntries(turns);
  assert.deepEqual(entries.map(e => [e.index, e.turn.text, e.label[0]]), [
    [0, "First", "Introduction"], [1, "Because", "Answer to your question"], [2, "Latest", "Teaching segment"]]);
  assert.deepEqual(timelineEntries([]), []);
});

test("a revisited segment is shown only for the session version it was chosen in", () => {
  const entries = timelineEntries(turns);
  assert.deepEqual(shownSegment(entries, null, "t1"), { entry: entries[2], revisiting: false });
  assert.deepEqual(shownSegment(entries, { at: "t1", index: 0 }, "t1"), { entry: entries[0], revisiting: true });
  assert.deepEqual(shownSegment(entries, { at: "t1", index: 0 }, "t2"), { entry: entries[2], revisiting: false }, "a new segment returns to the latest");
  assert.deepEqual(shownSegment(entries, { at: "t1", index: 2 }, "t1"), { entry: entries[2], revisiting: false });
  assert.deepEqual(shownSegment(entries, { at: "t1", index: 9 }, "t1"), { entry: entries[2], revisiting: false });
  assert.deepEqual(shownSegment([], null, undefined), { entry: null, revisiting: false });
});

test("every teaching state the server can report has an English and an Arabic label", () => {
  const states = ["initializing", "explaining", "demonstrating", "exploring", "awaiting_response", "feedback", "assessing", "remediating", "completed"] as const;
  assert.deepEqual(Object.keys(STATE_LABELS).sort(), [...states].sort());
  for (const state of states) {
    const [en, ar] = STATE_LABELS[state];
    assert.ok(en.trim() && ar.trim(), state);
    assert.match(ar, /[؀-ۿ]/, `${state} has Arabic text`);
  }
});

test("a board reveals its components in order and a board without reveal order shows everything", () => {
  const canvas = {
    kind: "composable" as const, version: 2 as const, active: 0,
    primitives: [
      { id: "a", title: "A", kind: "expression" as const, expression: "y = 2x", evidence_ids: ["e1"] },
      { id: "b", title: "B", kind: "code" as const, lines: ["print(1)"], evidence_ids: ["e1"], reveal: 2 },
      { id: "c", title: "C", kind: "expression" as const, expression: "y(1) = 2", evidence_ids: ["e1"], reveal: 1 },
    ],
  };
  assert.deepEqual(revealedPrimitives(canvas, 0).map(entry => entry.part.id), ["a"]);
  assert.deepEqual(revealedPrimitives(canvas, 1).map(entry => [entry.part.id, entry.index]), [["a", 0], ["c", 2]]);
  assert.deepEqual(revealedPrimitives(canvas, Number.POSITIVE_INFINITY).map(entry => entry.part.id), ["a", "b", "c"]);
});

test("status turns read in the learner's language; unknown kinds keep the server text", () => {
  const turn = (kind: string, extra: Record<string, unknown> = {}) => ({ role: "system", kind, text: "server text", ...extra }) as TeachingSession["turns"][number];
  assert.deepEqual(statusText(turn("detour_return")), ["You came back from the prerequisite check.", "عدت من فحص المتطلب السابق."]);
  assert.equal(statusText(turn("checkpoint", { is_correct: true }))?.[0], "Checkpoint answered correctly.");
  assert.equal(statusText(turn("checkpoint", { is_correct: false }))?.[1], "أُجيب عن سؤال التحقق، والإجابة غير صحيحة.");
  assert.equal(statusText(turn("something_new")), null);
  for (const kind of ["interrupted", "detour_start", "detour_declined", "detour_return"]) {
    const [en, ar] = statusText(turn(kind))!;
    assert.ok(en.length > 0 && /[؀-ۿ]/.test(ar), kind);
  }
});
