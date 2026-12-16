import { expect, test, type Page } from "@playwright/test";
import { applyCanvasInteraction } from "../../services/teaching-canvas-core";
import type { ComposableTeachingCanvas, ConceptState, DiagnosisEpisode, Item, Personalization, TeachingCanvas, TeachingSession } from "../../services/api-types";
import type { CanvasExpression } from "../../services/teaching-canvas-core";

const name = { en: "Test person", ar: "شخص الاختبار" };
const me = { id: "s", role: "student", onboarding_completed: true, name, courses: [{ course_id: "C1", access_role: "student", consent: "active" }] };
const course = { id: "C1", code: "ML 301", title: { en: "Machine Learning", ar: "تعلم الآلة" } };
const structure = {
  release_id: "r1", recent_practice_objective_id: "o-k3", unassigned: [],
  lectures: [
    { key: "L1", title: "Lecture 1", concepts: [{ concept_id: "k1", objective_id: "o-k1", label: { en: "Linear regression", ar: "الانحدار الخطي" }, p_mastery: 0.8, n_evidence: 4, evidence_band: "proficient", state: "completed", scope: "course", prerequisite_ids: [], sub_concepts: [] }] },
    { key: "L2", title: "Lecture 2", concepts: [{ concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing", state: "available", scope: "course", prerequisite_ids: [], sub_concepts: [] }] },
  ],
};
// The same course where Random forests builds on two concepts from Lecture 1: one mastered, one not yet practised.
const withPrerequisites = {
  ...structure,
  lectures: [
    { ...structure.lectures[0], concepts: [{ ...structure.lectures[0].concepts[0], evidence_band: "mastered" },
      { concept_id: "k2", objective_id: "o-k2", label: { en: "Decision trees", ar: "أشجار القرار" }, p_mastery: 0, n_evidence: 0, evidence_band: "not_assessed", state: "available", scope: "course", prerequisite_ids: [], sub_concepts: [] }] },
    { ...structure.lectures[1], concepts: [{ ...structure.lectures[1].concepts[0], prerequisite_ids: ["k1", "k2"] }] },
  ],
};
const expression = (id: string): CanvasExpression => [{ op: "variable", id }, { op: "constant", value: 2 }, { op: "multiply" }];
function canvasAt(x: number): ComposableTeachingCanvas {
  const y = x * 2;
  return {
    kind: "composable", version: 2, active: 0,
    primitives: [
      { id: "formula", title: "Function rule", kind: "expression", expression: `f(${x}) = ${y}`, evidence_ids: ["e1"] },
      { id: "plot", title: "Graph", kind: "plot", points: [[0, 0], [x, y]], evidence_ids: ["e1"] },
      { id: "table", title: "Values", kind: "table", rows: [["x", "f(x)"], [x, y]], evidence_ids: ["e1"] },
      { id: "input", title: "Input", kind: "slider", min: 0, max: 10, step: 1, value: x, variable_id: "x", evidence_ids: ["e1"] },
    ],
    variables: [{ id: "x", kind: "input", value: x }, { id: "y", kind: "derived", expression: expression("x") }],
    bindings: [
      { component_id: "formula", target: "expression", segments: [{ text: "f(" }, { variable: "x" }, { text: ") = " }, { variable: "y" }] },
      { component_id: "plot", target: "points", points: [{ x: [{ op: "constant", value: 0 }], y: [{ op: "constant", value: 0 }] }, { x: [{ op: "variable", id: "x" }], y: [{ op: "variable", id: "y" }] }] },
      { component_id: "table", target: "rows", rows: [["x", "f(x)"], [{ expression: [{ op: "variable", id: "x" }] }, { expression: [{ op: "variable", id: "y" }] }]] },
    ],
  };
}
function session(canvas = canvasAt(3)): TeachingSession {
  return {
    id: "studio-session", course_id: "C1", release_id: "r1", concept_id: "k3", objective_id: "o-k3",
    plan: [{ kind: "expression", id: "formula" }, { kind: "plot", id: "plot" }, { kind: "table", id: "table" }, { kind: "slider", id: "input" }],
    turns: [{ role: "teacher", kind: "segment", text: "A function maps each input to an output.", citations: ["e1"], strategy: "experiment", next_action: "investigate", response_interpretation: "not_assessed" }],
    canvas, focus_index: 0, strategy: "experiment", presentation_locale: "en", presentation_detail: "standard",
    pending_question: "What changes when the input increases?", next_action: "investigate", waiting: false,
    updated_at: "2026-12-07T10:00:00Z", check_recommended: true,
  };
}
const checkpointItem: Item = { delivery_id: "cp-1", objective_id: "o-k3", kind: "choice", prompt: { en: "Which output does f(4) give?", ar: "ما ناتج f(4)؟" }, options: [{ id: "a", text: { en: "Eight", ar: "ثمانية" } }, { id: "b", text: { en: "Six", ar: "ستة" } }], hints_available: 0 };
const whiteboard: ComposableTeachingCanvas = {
  kind: "composable", version: 2, active: 0,
  primitives: [
    { id: "rule", title: "Rule", kind: "expression", expression: "y = 2x", evidence_ids: ["e1"], reveal: 0, note: "Start from the rule." },
    { id: "loop", title: "Code from the lecture", kind: "code", lines: ["for x in range(3):", "    print(2 * x)"], evidence_ids: ["e1"], reveal: 1 },
    { id: "flow", title: "Whiteboard", kind: "diagram", evidence_ids: ["e1"], reveal: 2,
      shapes: [{ shape: "box", label: "Input x", x: 0, y: 1 }, { shape: "circle", label: "Double", x: 2, y: 1 }, { shape: "note", label: "Output y", x: 4, y: 1 }],
      arrows: [[0, 1], [1, 2]] },
  ],
};
// The board real course sessions use: cited sections, one after another.
const stepBoard: TeachingCanvas = { kind: "cited_step_flow", version: 1, edges: [[0, 1], [1, 2]], nodes: [
  { id: "n1", kind: "key_idea", text: "Regression predicts a continuous number from labelled examples.", evidence_ids: ["e1"] },
  { id: "n2", kind: "example", text: "House size in, price out: the line gives a price for a new house.", evidence_ids: ["e1"] },
  { id: "n3", kind: "common_mistake", text: "Predicting a category is classification, not regression.", evidence_ids: ["e1"] },
] };
const functions: ConceptState = { concept_id: "k1", objective_id: "o-k1", label: { en: "Functions", ar: "الدوال" }, p_mastery: 0.3, n_evidence: 1, evidence_band: "developing" };
const target: ConceptState = { concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing" };
const openEpisode: DiagnosisEpisode = { id: "ep-1", target, prerequisite: functions, parent_id: null, depth: 1, trigger: "reactive", stage: "diagnosing",
  outcome: null, reassessment: null, exit_reason: null, answers: { diagnosing: 0, remediating: 0, reassessing: 0 }, nested_candidates: [],
  policy_version: "d43-provisional-1", created_at: "2026-12-07T10:10:00Z", closed_at: null };
const wrongCheckpoint = { role: "system" as const, kind: "checkpoint", text: "Checkpoint answered; the answer was not correct." };
async function mockStudioApi(page: Page, options: { slowContinue?: boolean; boards?: boolean; steps?: boolean; labs?: TeachingSession["labs"]; detour?: boolean; personalization?: Personalization; prerequisites?: boolean } = {}) {
  const seen: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let saved: TeachingSession | null = null;
  let episode: DiagnosisEpisode | null = null;
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const body = request.method() === "GET" ? undefined : request.postDataJSON() as Record<string, unknown>;
    seen.push({ method: request.method(), path, body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/me") return json(me);
    if (path === "/me/onboarding") return json({ draft: null });
    if (path === "/me/personalization" && options.personalization) return json(options.personalization);
    if (path === "/me/personalization/choices") return json({ recorded: true });
    if (path === "/courses/C1/learning/studio-events") return json({ recorded: false });
    if (path === "/courses") return json({ items: [course], next_cursor: null });
    if (path === "/courses/C1/path") return json({ next: { next_objective_id: "o-k3", reason_code: "continue" }, objectives: [] });
    if (path === "/courses/C1/learning/structure") return json(options.prerequisites ? withPrerequisites : structure);
    if (path === "/courses/C1/learning/readiness") {
      const objective = url.searchParams.get("objective_id") ?? "o-k3";
      const target = { concept_id: objective.slice(2), objective_id: objective, label: { en: "Random forests", ar: "الغابات العشوائية" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing" };
      return json({ target, prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null, reason_code: "ready", reason: "", can_proceed: true });
    }
    if (path === "/courses/C1/learning/next") return json({ concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" }, activity: "practice", reason_code: "continue", reason: "", needs_prerequisite_check: false, remediation_required: false, can_proceed: true, original_target: { concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" } }, reactive: false });
    if (path === "/courses/C1/learning/teaching" && request.method() === "GET") return json({ session: saved });
    if (path === "/courses/C1/learning/teaching" && request.method() === "POST") {
      saved = session();
      if (options.labs) saved = { ...saved, labs: options.labs };
      if (options.detour) saved = { ...saved, state: "feedback", detour: { status: "offered", prerequisite: functions, wrong_answers: 2 },
        turns: [...saved.turns, wrongCheckpoint, wrongCheckpoint] };
      if (options.steps) saved = { ...saved, canvas: stepBoard, plan: stepBoard.nodes.map(node => ({ kind: node.kind, id: node.id })) };
      if (options.boards) saved = { ...saved, canvas: whiteboard, reveal_step: 0, last_reveal_step: 2, turns: saved.turns.map(turn => ({ ...turn, board: whiteboard })) };
      return json({ session: saved }, 201);
    }
    if (path === "/courses/C1/learning/teaching/studio-session/actions" && request.method() === "POST" && saved) {
      if (body?.action === "interact") {
        const updated = applyCanvasInteraction(saved.canvas as ComposableTeachingCanvas, String(body.component_id), Number(body.value));
        if (updated) saved = { ...saved, canvas: updated, updated_at: "2026-12-07T10:01:00Z" };
      } else if (body?.action === "ask") {
        // Asking while a segment is being prepared interrupts it: the server cancels that job.
        const turns = saved.waiting ? [...saved.turns, { role: "system" as const, kind: "interrupted", text: "" }] : saved.turns;
        saved = { ...saved, waiting: false, state: "awaiting_response", pending_question: String(body.text), turns: [...turns, { role: "student", kind: "ask", text: String(body.text) }], updated_at: "2026-12-07T10:02:00Z" };
      } else if (body?.action === "continue" && options.slowContinue) {
        saved = { ...saved, waiting: true, updated_at: "2026-12-07T10:04:00Z" };
      } else if (body?.action === "detour" && body.decision === "accept") {
        episode = { ...openEpisode };
        saved = { ...saved, state: "remediating", detour: { status: "active", episode_id: episode.id, prerequisite: functions },
          turns: [...saved.turns, { role: "system", kind: "detour_start", text: "Started a short check of Functions." }], updated_at: "2026-12-07T10:10:00Z" };
      } else if (body?.action === "detour" && body.decision === "decline") {
        saved = { ...saved, detour: null, turns: [...saved.turns, { role: "system", kind: "detour_declined", text: "" }], updated_at: "2026-12-07T10:11:00Z" };
      } else if (body?.action === "detour" && body.decision === "return") {
        episode = episode && { ...episode, stage: "closed", exit_reason: "learner_exit", closed_at: "2026-12-07T10:12:00Z" };
        saved = { ...saved, state: "feedback", detour: null, turns: [...saved.turns, { role: "system", kind: "detour_return", text: "" }], updated_at: "2026-12-07T10:12:00Z" };
      } else if (body?.action === "focus" && typeof body.index === "number") {
        saved = { ...saved, focus_index: body.index, updated_at: "2026-12-07T10:14:00Z" };
      } else if (body?.action === "reveal") {
        saved = { ...saved, reveal_step: typeof body.index === "number" ? body.index : (saved.reveal_step ?? 0) + 1, updated_at: "2026-12-07T10:08:00Z" };
      } else if (body?.action === "continue" && options.boards) {
        saved = { ...saved, canvas: canvasAt(3), reveal_step: 0, last_reveal_step: 0, turns: [...saved.turns, { role: "teacher", kind: "continue", text: "Now try the slider.", citations: ["e1"], strategy: "experiment", next_action: "investigate", response_interpretation: "not_assessed", board: canvasAt(3) }], updated_at: "2026-12-07T10:09:00Z" };
      } else if (body?.action === "checkpoint") {
        saved = { ...saved, state: "assessing", checkpoint: { delivery_id: "cp-1", answered: false, item: checkpointItem }, updated_at: "2026-12-07T10:05:00Z" };
      } else if (body?.action === "complete") {
        saved = { ...saved, state: "completed", updated_at: "2026-12-07T10:07:00Z" };
      } else if (body?.action === "continue") {
        saved = { ...saved, turns: [...saved.turns, { role: "teacher", kind: "continue", text: "Doubling the input doubles the output.", citations: ["e1"], strategy: "worked_example", next_action: "reflect", response_interpretation: "not_assessed" }], updated_at: "2026-12-07T10:04:00Z" };
      } else if (body?.action === "respond") {
        saved = { ...saved, state: "feedback", pending_question: "What happens when the input is zero?", turns: [...saved.turns, { role: "student", kind: "respond", text: String(body.text) },
          { role: "teacher", kind: "respond", text: "Right: a bigger input gives a bigger output.", citations: ["e1"], strategy: "inquiry", next_action: "ask", response_interpretation: "understood" }], updated_at: "2026-12-07T10:15:00Z" };
      } else if (body?.action === "return") {
        saved = { ...saved, pending_question: undefined, turns: [...saved.turns, { role: "teacher", kind: "return", text: "Return to the objective." }], updated_at: "2026-12-07T10:03:00Z" };
      }
      return json({ session: saved });
    }
    if (path.endsWith("/attempts") && saved?.checkpoint) {
      saved = { ...saved, state: "feedback", checkpoint: { delivery_id: "cp-1", answered: true, is_correct: true }, turns: [...saved.turns, { role: "system", kind: "checkpoint", text: "Checkpoint answered.", is_correct: true } as TeachingSession["turns"][number]], updated_at: "2026-12-07T10:06:00Z" };
      return json({ event_id: "cp-event", duplicate: false, is_correct: true, correct_option_id: "a", feedback: { en: "Doubling four gives eight.", ar: "ضعف الأربعة ثمانية." }, mastery: 0.4 });
    }
    if (path === "/courses/C1/learning/diagnosis") return json({ active: episode?.stage === "closed" ? null : episode, episodes: episode ? [episode] : [] });
    if (path === "/courses/C1/learning/diagnosis/ep-1/exit" && episode && saved) {
      // Leaving the check on the lecture page closes it; the teaching session then returns on its own.
      episode = { ...episode, stage: "closed", exit_reason: "learner_exit", closed_at: "2026-12-07T10:13:00Z" };
      saved = { ...saved, state: "feedback", detour: null, turns: [...saved.turns, { role: "system", kind: "detour_return", text: "" }], updated_at: "2026-12-07T10:13:00Z" };
      return json(episode);
    }
    if (path === "/courses/C1/learning/position") return json({ current: null, recent: [] });
    if (path === "/courses/C1/announcements") return json({ items: [], next_cursor: null });
    return json({ code: "not_mocked" }, 404);
  });
  return seen;
}

test("Session Studio keeps grounded teaching, reactive canvas controls, interruptions, resume and formal checks separate", async ({ page }) => {
  const seen = await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await expect(teacher.getByRole("button", { name: "Start teaching" })).toBeVisible();
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 1 of 3 · Learn");
  // The teacher's explanation waits behind a fold; the approach and sources are in the lesson details.
  await expect(teacher.getByText("A function maps each input to an output.")).toBeHidden();
  await teacher.getByText("Teacher's explanation").click();
  await expect(teacher.getByText("A function maps each input to an output.")).toBeVisible();
  await expect(teacher.getByText("Approach: Interactive experiment · Next: Investigate")).toBeHidden();
  await teacher.getByRole("button", { name: "Lesson details" }).click();
  await expect(teacher.getByText("Approach: Interactive experiment · Next: Investigate")).toBeVisible();
  await expect(teacher.getByText("Next: Investigate")).toBeVisible();
  await expect(teacher.getByText("Course sources: e1")).toBeVisible();
  await expect(page.getByText("Development preview · scripted teaching content, not live AI")).toHaveCount(0);

  const slider = teacher.getByRole("slider");
  await slider.press("End");
  // The formula is typeset; screen readers get its original text as the name.
  await expect(teacher.getByRole("math", { name: "f(10) = 20" })).toBeVisible();
  await expect(teacher.getByRole("img", { name: "Graph: (0, 0); (10, 20)" })).toBeVisible();
  await expect.poll(() => seen.some(call => call.path.endsWith("/actions") && call.body?.action === "interact" && call.body.value === 10)).toBe(true);

  await page.reload();
  await expect(teacher.getByRole("math", { name: "f(10) = 20" })).toBeVisible();
  await expect.poll(() => seen.filter(call => call.method === "GET" && call.path === "/courses/C1/learning/teaching").length).toBeGreaterThan(1);
  await teacher.getByRole("button", { name: "Interrupt with a question" }).click();
  await teacher.getByRole("textbox", { name: "Ask the teacher" }).fill("Why does the output double?");
  await teacher.getByRole("button", { name: "Ask", exact: true }).click();
  await expect.poll(() => seen.some(call => call.body?.action === "ask" && call.body.text === "Why does the output double?")).toBe(true);
  // The open question and the answer box under it are the "Your turn" step.
  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await expect(teacher.getByText("Open teaching question: Why does the output double?")).toBeVisible();
  await expect(teacher.getByRole("textbox", { name: "Respond to the teaching question" })).toBeVisible();
  await teacher.getByRole("button", { name: "Return to objective" }).click();
  await expect.poll(() => seen.some(call => call.body?.action === "return")).toBe(true);

  await teacher.getByRole("button", { name: "Next: Check" }).click();
  await teacher.getByRole("button", { name: "Open understanding check" }).click();
  await expect(page.getByTestId("learning-explanation")).toBeHidden();
  await expect(page.getByTestId("learning-understanding-check")).toBeVisible();
  await expect(page.getByTestId("learning-understanding-check").getByRole("heading", { name: "Understanding check" })).toBeVisible();
});

test("Session Studio keeps themes and panel navigation usable on a narrow screen", async ({ page }) => {
  await mockStudioApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/student/courses/C1/lectures/L2");
  const shell = page.getByTestId("learning-workspace");
  const lightTheme = page.getByRole("button", { name: "Light theme" });
  await lightTheme.click();
  const lightCanvas = await shell.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.getByRole("button", { name: "Dark theme" }).click();
  const darkCanvas = await shell.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(darkCanvas).not.toBe(lightCanvas);

  await expect(page.getByRole("button", { name: "Concepts", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "roadmap");
  await page.getByRole("button", { name: "Notch Teacher", exact: true }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "support");
  await page.getByRole("button", { name: "Learning", exact: true }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "learning");
  await expect(page.getByRole("region", { name: "Interactive teacher" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("Prerequisites: each shows its mastery, all can be listed, and Review opens one with a way back", async ({ page }) => {
  const seen = await mockStudioApi(page, { prerequisites: true });
  await page.goto("/student/courses/C1/lectures/L2");
  await expect(page.getByRole("heading", { level: 1, name: "Random forests" })).toBeVisible();
  // Opening a concept to learn it shows it as in progress, never as mastered.
  const roadmap = page.getByRole("navigation", { name: "Lecture roadmap" });
  await expect(roadmap.getByRole("button", { name: /^Random forests/ })).toContainText("In progress");
  await expect(roadmap.getByRole("button", { name: /^Random forests/ })).not.toContainText("Mastered");

  const card = page.getByTestId("prerequisites");
  await expect(card.getByText("Linear regression", { exact: true })).toBeVisible();
  await expect(card.getByText("Mastered", { exact: true })).toBeVisible();
  await expect(card.getByText("Decision trees", { exact: true })).toHaveCount(0);
  const all = card.getByRole("button", { name: "All prerequisites (2)" });
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await all.click();
  await expect(card.getByText("Decision trees", { exact: true })).toBeVisible();
  await expect(card.getByText("Not yet assessed", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");

  // Reviewing a prerequisite that is not a gap just opens it (no check starts), with a way back.
  await card.getByRole("button", { name: "Review prerequisite: Linear regression" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Linear regression" })).toBeVisible();
  expect(seen.some(call => call.path.includes("/learning/diagnosis") && call.method === "POST"), "opening a prerequisite starts no check").toBe(false);
  const back = page.getByRole("button", { name: "Back to Random forests" });
  await back.click();
  await expect(page.getByRole("heading", { level: 1, name: "Random forests" })).toBeVisible();
  await expect(back).toHaveCount(0);
});

test("Studio shell collapses each side panel per learner, keeps the tutor reachable in Focus Mode and revisits earlier segments", async ({ page }) => {
  const seen = await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  const shell = page.getByTestId("learning-workspace");
  const columns = shell.locator(":scope > div[data-panel]");
  const roadmap = page.getByRole("navigation", { name: "Lecture roadmap" });
  const support = page.getByRole("complementary", { name: "Learning support" });
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeVisible();
  // The lecture's name sits in the workspace header, after the course code.
  await expect(shell.locator("header").getByText("Lecture 2", { exact: true })).toBeVisible();
  await expect(support.getByRole("tab", { name: "Chat" })).toBeVisible();

  // Each side panel collapses on its own, and the choice survives a reload for this learner.
  await page.getByTestId("hide-roadmap").click();
  await expect(columns).toHaveAttribute("data-roadmap", "collapsed");
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeHidden();
  await expect(support.getByRole("tab", { name: "Chat" })).toBeVisible();
  await page.getByTestId("hide-support").click();
  await expect(columns).toHaveAttribute("data-support", "collapsed");
  await expect(support.getByRole("tab", { name: "Chat" })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("notch.studio.layout.v1:s"))).toBe(JSON.stringify({ roadmapCollapsed: true, supportCollapsed: true }));
  await page.reload();
  await expect(columns).toHaveAttribute("data-roadmap", "collapsed");
  await expect(columns).toHaveAttribute("data-support", "collapsed");
  await page.getByRole("button", { name: "Show roadmap" }).click();
  await page.getByRole("button", { name: "Show Notch Teacher" }).click();
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeVisible();
  await expect(support.getByRole("tab", { name: "Chat" })).toBeVisible();

  // Focus Mode hides both panels without changing the saved layout; the tutor opens from the side.
  const focus = page.getByTestId("focus-mode");
  await focus.click();
  await expect(focus).toHaveAccessibleName("Exit Focus");
  await expect(shell).toHaveAttribute("data-focus", "on");
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeHidden();
  await expect(support.getByRole("tab", { name: "Chat" })).toBeHidden();
  await page.getByRole("button", { name: "Show Notch Teacher" }).click();
  await expect(support.getByRole("tab", { name: "Chat" })).toBeVisible();
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("notch.studio.layout.v1:s"))).toBe(JSON.stringify({ roadmapCollapsed: false, supportCollapsed: false }));
  await page.keyboard.press("Escape");
  await expect(focus).toHaveAccessibleName("Focus Mode");
  await expect(shell).not.toHaveAttribute("data-focus", "on");
  await expect(roadmap.getByRole("heading", { name: "Lecture concepts" })).toBeVisible();

  // The timeline lists teacher segments; an earlier one can be reread, then the latest returns.
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await teacher.getByText("Teacher's explanation").click();
  await expect(teacher.getByText("A function maps each input to an output.")).toBeVisible();
  await expect(page.getByTestId("session-timeline")).toHaveCount(0);
  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await teacher.getByRole("button", { name: "Skip to the check" }).click();
  await teacher.getByRole("button", { name: "Next teaching segment" }).click();
  await expect(teacher.getByTestId("teacher-segment")).toContainText("Doubling the input doubles the output.");
  // The segment history lives in the lesson details.
  const timeline = teacher.getByRole("navigation", { name: "Session timeline" });
  await expect(timeline).toBeHidden();
  await teacher.getByRole("button", { name: "Lesson details" }).click();
  await expect(timeline.getByRole("button")).toHaveCount(2);
  await expect(timeline.getByRole("button", { name: "2 Next segment · Worked example" })).toHaveAttribute("aria-current", "step");
  const actions = seen.filter(call => call.path.endsWith("/actions")).length;
  await timeline.getByRole("button", { name: "1 Teaching segment · Interactive experiment" }).click();
  await expect(teacher.getByTestId("teacher-segment")).toContainText("A function maps each input to an output.");
  await expect(teacher.getByText("Reviewing segment 1 of 2.", { exact: false })).toBeVisible();
  // Choosing a segment closes the details so the reread segment is in view.
  await expect(timeline).toBeHidden();
  await teacher.getByRole("button", { name: "Lesson details" }).click();
  await expect(timeline.getByRole("button", { name: "1 Teaching segment · Interactive experiment" })).toHaveAttribute("aria-current", "step");
  await expect(timeline.getByRole("button", { name: "2 Next segment · Worked example" })).not.toHaveAttribute("aria-current", "step");
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toHaveCount(0);
  await expect(teacher.getByTestId("composable-teaching-canvas")).toHaveCount(0);
  expect(seen.filter(call => call.path.endsWith("/actions")).length, "rereading a segment is client-side only").toBe(actions);
  await teacher.getByRole("button", { name: "Back to the latest segment" }).click();
  await expect(teacher.getByTestId("teacher-segment")).toContainText("Doubling the input doubles the output.");
  await expect(teacher.getByTestId("teacher-segment").getByText("Doubling the input doubles the output.")).toBeVisible();
  await expect(teacher.getByRole("button", { name: "Next: Your turn" })).toBeVisible();
});

test("Teaching states: a graded checkpoint pauses the teacher, counts once and hands back; a question interrupts a pending segment", async ({ page }) => {
  const seen = await mockStudioApi(page, { slowContinue: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Explaining");

  // A question while the next segment is still being prepared interrupts it instead of waiting.
  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await teacher.getByRole("button", { name: "Skip to the check" }).click();
  await teacher.getByRole("button", { name: "Next teaching segment" }).click();
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toBeDisabled();
  const ask = teacher.getByRole("textbox", { name: "Interrupt with a question" });
  await expect(ask).toBeEnabled();
  await ask.fill("Is f linear?");
  await teacher.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Waiting for your answer");
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toBeEnabled();
  // The progress bar goes back to an earlier step: the question is waiting in "Your turn".
  await teacher.getByRole("list", { name: "Lesson steps" }).getByRole("button", { name: "Step 2: Your turn" }).click();
  await expect(teacher.getByText("Open teaching question: Is f linear?")).toBeVisible();

  // The graded checkpoint shows one bank question; the teacher's own actions are hidden meanwhile.
  await teacher.getByRole("button", { name: "Skip to the check" }).click();
  await teacher.getByRole("button", { name: "Graded checkpoint" }).click();
  const checkpoint = teacher.getByTestId("teaching-checkpoint");
  await expect(checkpoint.getByText("Which output does f(4) give?")).toBeVisible();
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Graded checkpoint");
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toHaveCount(0);
  await expect(teacher.getByRole("textbox")).toHaveCount(0);
  await checkpoint.getByRole("radio", { name: "Eight" }).check();
  await checkpoint.getByRole("button", { name: "Check answer" }).click();
  await expect(checkpoint.getByText("Doubling four gives eight.")).toBeVisible();
  await expect(checkpoint.getByRole("button", { name: "Next question" })).toHaveCount(0);
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Feedback");
  const attempts = seen.filter(call => call.path.endsWith("/attempts"));
  expect(attempts).toHaveLength(1);
  expect(attempts[0].body).toMatchObject({ delivery_id: "cp-1", selected_option_id: "a", context: "practice" });
  expect(seen.filter(call => call.body?.action === "checkpoint")).toHaveLength(1);
  // Phase 8 (B9): the opened checkpoint is reported by its ids only; its outcome stays with the answer event.
  const reported = seen.filter(call => call.path === "/courses/C1/learning/studio-events" && call.body?.event_type === "teaching_checkpoint");
  expect(reported.map(call => Object.keys(call.body ?? {}).sort())).toEqual([["client_sequence", "delivery_id", "event_type", "teaching_session_id"]]);
  expect(reported[0].body).toMatchObject({ teaching_session_id: "studio-session", delivery_id: "cp-1" });

  // After a reload the answered checkpoint shows its outcome and never opens a second question.
  await page.reload();
  await expect(checkpoint.getByText("You answered this checkpoint correctly.")).toBeVisible();
  await expect(checkpoint.getByRole("radio")).toHaveCount(0);
  expect(seen.filter(call => call.body?.action === "checkpoint")).toHaveLength(1);
  await checkpoint.getByRole("button", { name: "Continue teaching" }).click();
  await expect.poll(() => seen.filter(call => call.body?.action === "continue").length).toBe(2);
});

test("Whiteboard: a board reveals step by step, survives a reload, and an earlier segment shows its own board", async ({ page }) => {
  const seen = await mockStudioApi(page, { boards: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  const board = teacher.getByTestId("composable-teaching-canvas");
  await expect(board.getByText("y = 2x")).toBeVisible();
  await expect(board.getByText("Start from the rule.")).toBeVisible();
  await expect(board.getByText("print(2 * x)")).toHaveCount(0);
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 1 of 5 · Board 1");

  await teacher.getByRole("button", { name: "Next: Board 2" }).click();
  await expect(board.getByText("print(2 * x)")).toBeVisible();
  await expect(board.getByRole("img", { name: /Whiteboard/ })).toHaveCount(0);
  await page.reload();
  await expect(board.getByText("print(2 * x)")).toBeVisible();
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 2 of 5 · Board 2");
  await teacher.getByRole("button", { name: "Show the whole board" }).click();
  const diagram = board.getByRole("img", { name: "Whiteboard: Input x → Double; Double → Output y" });
  await expect(diagram).toBeVisible();
  await expect(diagram.locator("text")).toHaveText(["Input x", "Double", "Output y"]);
  expect(seen.filter(call => call.body?.action === "reveal").map(call => call.body?.index ?? null)).toEqual([null, 2]);
  await expect(teacher.getByRole("button", { name: "Replay from the first step" })).toBeVisible();

  // A new segment brings a new board; the earlier segment shows its own board again, read only.
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 3 of 5 · Board 3");
  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await teacher.getByRole("button", { name: "Skip to the check" }).click();
  await teacher.getByRole("button", { name: "Next teaching segment" }).click();
  await expect(teacher.getByTestId("teacher-segment")).toContainText("Now try the slider.");
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 1 of 3 · Learn");
  await teacher.getByRole("button", { name: "Lesson details" }).click();
  await teacher.getByRole("navigation", { name: "Session timeline" }).getByRole("button").first().click();
  const earlier = teacher.getByTestId("segment-board");
  await expect(earlier.getByRole("img", { name: /Whiteboard: Input x/ })).toBeVisible();
  await expect(earlier.getByText("print(2 * x)")).toBeVisible();
  await expect(teacher.getByRole("slider")).toHaveCount(0);
});

test("Step board: a course session's sections read as one board, and choosing a section moves the teacher's focus", async ({ page }) => {
  const seen = await mockStudioApi(page, { steps: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  const board = teacher.getByRole("group", { name: "Interactive teaching canvas" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Random forests");
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 1 of 5 · Key idea");
  // One section at a time: the current one fills the board, the others wait as chips.
  await expect(board).toContainText("Regression predicts a continuous number");
  await expect(board).not.toContainText("House size in, price out");
  const steps = board.getByRole("list", { name: "Grounded teaching sequence" }).getByRole("button");
  await expect(steps).toHaveCount(3);
  await expect(steps.first()).toHaveAttribute("aria-current", "step");
  await expect(steps.nth(1)).toContainText("Example");
  await steps.nth(1).click();
  await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(steps.first()).not.toHaveAttribute("aria-current", "step");
  await expect(board).toContainText("House size in, price out");
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 2 of 5 · Example");
  await teacher.getByRole("button", { name: "Next: Common mistake" }).click();
  await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
  expect(seen.filter(call => call.body?.action === "focus").map(call => call.body?.index)).toEqual([1, 2]);

  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  const arabicBoard = page.getByRole("group", { name: "سبورة التدريس التفاعلية" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("الغابات العشوائية");
  await expect(arabicBoard).toContainText("خطأ شائع");
  await expect(arabicBoard.getByRole("list", { name: "تسلسل تدريس مستند إلى المقرر" }).getByRole("button")).toHaveCount(3);
  if (process.env.STEP_SHOTS) {
    await page.getByRole("button", { name: "Switch to English" }).click();
    await teacher.screenshot({ path: `${process.env.STEP_SHOTS}/step-en.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Switch to Arabic" }).click();
    await page.getByRole("region", { name: "المدرّس التفاعلي" }).screenshot({ path: `${process.env.STEP_SHOTS}/step-ar-phone.png` });
  }
});

test("Guided lesson: one step at a time, an answer under its question, the teacher's feedback, then the graded check", async ({ page }) => {
  const seen = await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await expect(teacher.getByRole("list", { name: "Lesson steps" }).getByRole("button")).toHaveCount(3);
  await expect(teacher.getByRole("button", { name: "Step 1: Learn" })).toHaveAttribute("aria-current", "step");

  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 2 of 3 · Your turn");
  await expect(teacher.getByTestId("composable-teaching-canvas")).toHaveCount(0);
  const send = teacher.getByRole("button", { name: "Send answer" });
  await expect(send).toBeDisabled();
  await teacher.getByRole("textbox", { name: "Respond to the teaching question" }).fill("The output grows too");
  await send.click();
  await expect.poll(() => seen.filter(call => call.body?.action === "respond").map(call => call.body?.text)).toEqual(["The output grows too"]);

  // The teacher's reply opens the next segment, with the learner's own words under it.
  const feedback = teacher.getByTestId("teacher-feedback");
  await expect(feedback).toContainText("Teacher · You have got it");
  await expect(feedback).toContainText("Right: a bigger input gives a bigger output.");
  await expect(feedback).toContainText("You wroteThe output grows too");
  await expect(teacher.getByTestId("lesson-step")).toHaveText("Step 1 of 4 · Feedback");
  await teacher.getByRole("button", { name: "Next: Learn" }).click();
  await expect(teacher.getByTestId("composable-teaching-canvas")).toBeVisible();
  await teacher.getByRole("button", { name: "Next: Your turn" }).click();
  await expect(teacher.getByText("Open teaching question: What happens when the input is zero?")).toBeVisible();

  // The graded check is the last step; the learner may also move on without it.
  await teacher.getByRole("button", { name: "Skip to the check" }).click();
  await expect(teacher.getByText("Next step · counts toward mastery")).toBeVisible();
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toBeEnabled();
  await teacher.getByRole("button", { name: "Start the check" }).click();
  await expect(teacher.getByTestId("teaching-checkpoint").getByText("Which output does f(4) give?")).toBeVisible();
  await expect(teacher.getByRole("list", { name: "Lesson steps" })).toHaveCount(0);
  expect(seen.filter(call => call.body?.action === "checkpoint")).toHaveLength(1);
});

test("Guided lesson: the lesson details open from the header and can end the session", async ({ page }) => {
  const seen = await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  const details = teacher.getByRole("region", { name: "Lesson details" });
  await expect(details).toBeHidden();
  const open = teacher.getByRole("button", { name: "Lesson details" });
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(details).toContainText("Course sources: e1");
  await expect(details).toContainText("Grounded teaching · informal responses do not change mastery.");
  await details.getByRole("button", { name: "Finish this session" }).click();
  await expect.poll(() => seen.some(call => call.body?.action === "complete")).toBe(true);
  await expect(details).toBeHidden();
  await expect(teacher.getByText("You finished this teaching session.", { exact: false })).toBeVisible();
});

test("Labs: only the labs the instructor enabled for this concept appear, run in the browser and can be sent to the teacher", async ({ page }) => {
  const seen = await mockStudioApi(page, { labs: ["function-derivative", "activation-gradient"] });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  const labs = teacher.getByTestId("teaching-labs");
  await expect(labs.getByRole("button")).toHaveText(["Function and derivative explorer", "Activation and gradient-step lab"]);
  const toggle = labs.getByRole("button", { name: "Function and derivative explorer" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const lab = teacher.getByTestId("lab-function-derivative");
  const status = lab.locator("p[role=status]");
  await expect(status).toHaveText("Frame 1: at x₀ = 1, f(x₀) = 1. With h = 1 the secant slope is 3; the derivative is 2.");
  await lab.getByRole("button", { name: "Next frame" }).click();
  await expect(status).toContainText("With h = 0.5 the secant slope is 2.5");
  await expect(lab.getByText("Frame 2 / 5")).toBeVisible();
  // Changing a parameter recomputes in the browser and starts again from the first frame; no value is sent
  // (the one "used" event went with the first frame step above).
  const before = seen.length;
  await lab.getByRole("slider").nth(3).press("ArrowRight");
  await expect(status).toContainText("at x₀ = 1.25");
  await expect(lab.getByText("Frame 1 / 5")).toBeVisible();
  expect(seen.slice(before).filter(call => call.method !== "GET")).toEqual([]);

  await lab.getByRole("button", { name: "Ask the teacher about this" }).click();
  const asks = seen.filter(call => call.body?.action === "ask");
  expect(asks).toHaveLength(1);
  expect(String(asks[0].body?.text)).toContain("In the Function and derivative explorer: Frame 1: at x₀ = 1.25");
  await teacher.getByText(/Teaching conversation/).click();
  await expect(teacher.getByText(/Can you explain what this shows\?/).first()).toBeVisible();

  await labs.getByRole("button", { name: "Activation and gradient-step lab" }).click();
  await expect(teacher.getByTestId("lab-function-derivative")).toHaveCount(0);
  await expect(teacher.getByTestId("lab-activation-gradient").getByRole("img")).toBeVisible();

  // Phase 8 (B9): each lab reports only its id and what was done, once per kind; never a value, text or time.
  const events = seen.filter(call => call.path === "/courses/C1/learning/studio-events").map(call => call.body);
  expect(events.map(event => { const { client_sequence: sequence, ...rest } = event ?? {}; expect(typeof sequence).toBe("number"); return rest; })).toEqual([
    { event_type: "lab_interaction", teaching_session_id: "studio-session", lab_id: "function-derivative", action: "opened" },
    { event_type: "lab_interaction", teaching_session_id: "studio-session", lab_id: "function-derivative", action: "used" },
    { event_type: "lab_interaction", teaching_session_id: "studio-session", lab_id: "function-derivative", action: "asked" },
    { event_type: "lab_interaction", teaching_session_id: "studio-session", lab_id: "activation-gradient", action: "opened" },
  ]);
});

test("Labs: a session without enabled labs shows no lab controls", async ({ page }) => {
  await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await expect(teacher.getByTestId("composable-teaching-canvas")).toBeVisible();
  await expect(teacher.getByTestId("teaching-labs")).toHaveCount(0);
});

test("Detour: after repeated errors the teacher offers a prerequisite check, waits during it and resumes when it ends", async ({ page }) => {
  const seen = await mockStudioApi(page, { detour: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  const offer = teacher.getByTestId("detour-offer");
  await expect(offer).toContainText("You missed 2 graded questions in this session. This idea builds on Functions.");
  await offer.getByRole("button", { name: "Check the prerequisite" }).click();
  expect(seen.filter(call => call.body?.action === "detour").map(call => call.body?.decision)).toEqual(["accept"]);

  // The teacher waits; the lecture page shows the check with its own actions.
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Reviewing a prerequisite");
  await expect(teacher.getByTestId("detour-active")).toContainText("Checking a prerequisite: Functions");
  await expect(teacher.getByRole("button", { name: "Next teaching segment" })).toHaveCount(0);
  await expect(teacher.getByRole("button", { name: /^Next: / })).toHaveCount(0);
  await expect(teacher.getByRole("slider")).toBeDisabled();
  const check = page.getByTestId("prerequisite-check");
  await expect(check).toContainText("Checking a prerequisite: Functions");

  // Leaving the check there brings the teacher back to the step it left.
  await check.getByRole("button", { name: "Leave the check" }).click();
  await expect(check).toContainText("You left the check. Nothing was decided.");
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Feedback");
  await expect(teacher.getByTestId("detour-active")).toHaveCount(0);
  await expect(teacher.getByRole("button", { name: "Next: Your turn" })).toBeEnabled();
  await teacher.getByText(/Teaching conversation/).click();
  await expect(teacher.getByText("You came back from the prerequisite check.")).toBeVisible();
});

test("Detour: the learner can decline the check and keep the lesson", async ({ page }) => {
  const seen = await mockStudioApi(page, { detour: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await teacher.getByTestId("detour-offer").getByRole("button", { name: "Keep learning here" }).click();
  await expect(teacher.getByTestId("detour-offer")).toHaveCount(0);
  await expect(page.getByTestId("prerequisite-check")).toHaveCount(0);

  await page.reload();
  await expect(teacher.getByTestId("detour-offer")).toHaveCount(0);
  expect(seen.filter(call => call.body?.action === "detour").map(call => call.body?.decision)).toEqual(["decline"]);
});

test("Detour: the learner can come back from the check at any time", async ({ page }) => {
  const seen = await mockStudioApi(page, { detour: true });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await teacher.getByTestId("detour-offer").getByRole("button", { name: "Check the prerequisite" }).click();
  await expect(page.getByTestId("prerequisite-check")).toBeVisible();
  await teacher.getByTestId("detour-active").getByRole("button", { name: "Back to the lesson now" }).click();
  await expect(teacher.getByTestId("teaching-state")).toHaveText("Now: Feedback");
  await expect(page.getByTestId("prerequisite-check")).toHaveCount(0);
  await expect(teacher.getByRole("button", { name: "Next: Your turn" })).toBeEnabled();
  expect(seen.filter(call => call.body?.action === "detour").map(call => call.body?.decision)).toEqual(["accept", "return"]);
});

test("Personalization: learned defaults start the lesson, and only explicit choices are counted", async ({ page }) => {
  const seen = await mockStudioApi(page, { labs: ["function-derivative"], personalization: {
    automatic: true, locks: [], learn_after: 3, policy_version: "ls-counts-v1", learned: { detail: "brief", language: "ar" },
    signals: [{ signal: "detail", value: "brief", count: 3, last_day: "2026-12-10" }, { signal: "language", value: "ar", count: 4, last_day: "2026-12-10" }] } });
  await page.goto("/student/courses/C1/lectures/L2");
  const teacher = page.getByRole("region", { name: "Interactive teacher" });
  await teacher.getByRole("button", { name: "Start teaching" }).click();
  await expect(teacher.getByTestId("composable-teaching-canvas")).toBeVisible();
  const started = seen.find(call => call.method === "POST" && call.path === "/courses/C1/learning/teaching");
  expect(started?.body).toMatchObject({ locale: "ar", detail: "brief" });
  const choices = () => seen.filter(call => call.path === "/me/personalization/choices").map(call => call.body);
  expect(choices()).toEqual([]);

  await page.getByRole("button", { name: "Personalize" }).click();
  const dialog = page.getByRole("dialog", { name: "Personalize" });
  await expect(dialog.getByTestId("personalize-learned")).toBeVisible();
  await expect(dialog.getByTestId("personalize-detail")).toHaveValue("brief");
  await dialog.getByTestId("personalize-detail").selectOption("detailed");
  await dialog.getByTestId("personalize-language").selectOption("");
  await dialog.getByRole("button", { name: "Return to default" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await teacher.getByTestId("teaching-labs").getByRole("button", { name: "Function and derivative explorer" }).click();
  await teacher.getByTestId("teaching-labs").getByRole("button", { name: "Function and derivative explorer" }).click();
  // "Same as the interface", returning to default and closing a lab are not choices.
  await expect.poll(choices).toEqual([{ signal: "detail", value: "detailed" }, { signal: "activity", value: "lab" }]);
});

/** Controls inside `scope` that a screen reader would announce without a name. */
async function unnamedControls(scope: import("@playwright/test").Locator) {
  return scope.evaluate(root => [...root.querySelectorAll("button, input, select, textarea, [role=switch]")].filter(element => {
    const control = element as HTMLInputElement;
    const labelled = control.getAttribute("aria-labelledby")?.split(" ").map(id => document.getElementById(id)?.textContent ?? "").join("");
    const name = control.getAttribute("aria-label") || labelled || [...(control.labels ?? [])].map(label => label.textContent).join("") || (control.tagName === "BUTTON" ? control.textContent : "");
    return !name?.trim();
  }).map(element => element.outerHTML.slice(0, 120)));
}

test("Arabic: the teacher, its labs and the prerequisite offer read right to left, with named controls and numbers kept left to right", async ({ page }) => {
  const seen = await mockStudioApi(page, { labs: ["function-derivative"], detour: true });
  await page.goto("/student/courses/C1/lectures/L2");
  // In live mode the language is kept in memory only; the learner switches it with the portal's own control.
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  const teacher = page.getByRole("region", { name: "المدرّس التفاعلي" });
  await teacher.getByRole("button", { name: "ابدأ التدريس" }).click();

  const offer = teacher.getByRole("region", { name: "فحص مقترح لمتطلب سابق" });
  await expect(offer).toContainText("لم تُصب في 2 من أسئلة التحقق في هذه الجلسة. تعتمد هذه الفكرة على الدوال");
  await expect(offer.getByRole("button", { name: "افحص المتطلب السابق" })).toBeVisible();
  await expect(offer.getByRole("button", { name: "تابع التعلّم هنا" })).toBeVisible();
  // The offered check is a choice: declining it keeps the lesson (and is reachable from the keyboard).
  await offer.getByRole("button", { name: "تابع التعلّم هنا" }).focus();
  await page.keyboard.press("Enter");
  await expect(offer).toHaveCount(0);
  expect(seen.filter(call => call.body?.action === "detour").map(call => call.body?.decision)).toEqual(["decline"]);

  const labs = teacher.getByTestId("teaching-labs");
  await expect(labs).toContainText("مختبرات من مدرّس المقرر");
  await labs.getByRole("button", { name: "مستكشف الدالة والمشتقة" }).click();
  const lab = teacher.getByTestId("lab-function-derivative");
  await expect(lab.getByRole("heading", { level: 3 })).not.toHaveText("");
  // Plots and readings are numbers: they stay left to right inside the right-to-left page.
  await expect(lab.locator("figure")).toHaveAttribute("dir", "ltr");
  for (const reading of await lab.locator("dd").all()) await expect(reading).toHaveAttribute("dir", "ltr");
  await expect(lab.getByRole("button", { name: "الإطار التالي" })).toBeVisible();
  await expect(lab.getByRole("button", { name: "اسأل المدرّس عن هذا" })).toBeVisible();
  // Sliders are labelled (by the browser's own name computation) and move with the keyboard.
  await expect(lab.getByRole("slider", { name: /النقطة x₀/ })).toBeVisible();
  const slider = lab.getByRole("slider").first();
  await slider.focus();
  await page.keyboard.press("ArrowUp");
  await expect(lab.locator("p[role=status]")).not.toHaveText("");

  expect(await unnamedControls(teacher)).toEqual([]);
  // Nothing on the page scrolls sideways in Arabic.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("Arabic: the Personalize menu reports a changed preference by name and value only", async ({ page }) => {
  const seen = await mockStudioApi(page);
  await page.goto("/student/courses/C1/lectures/L2");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await page.getByRole("button", { name: "تخصيص", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "تخصيص" });
  expect(await unnamedControls(dialog)).toEqual([]);
  await dialog.getByTestId("personalize-detail").selectOption("detailed");
  await dialog.getByTestId("personalize-language").selectOption("en");
  await expect.poll(() => seen.filter(call => call.path === "/courses/C1/learning/studio-events").length).toBe(2);
  const events = seen.filter(call => call.path === "/courses/C1/learning/studio-events").map(call => call.body);
  expect(events.map(event => { const { client_sequence: sequence, ...rest } = event ?? {}; expect(typeof sequence).toBe("number"); return rest; })).toEqual([
    { event_type: "preference_changed", preference: "detail", value: "detailed" },
    { event_type: "preference_changed", preference: "language", value: "en" },
  ]);
});
