import { expect, test, type Page } from "@playwright/test";
import { applyCanvasInteraction } from "../../services/teaching-canvas-core";
import type { ComposableTeachingCanvas, TeachingSession } from "../../services/api-types";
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
async function mockStudioApi(page: Page) {
  const seen: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let saved: TeachingSession | null = null;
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
    if (path === "/courses") return json({ items: [course], next_cursor: null });
    if (path === "/courses/C1/path") return json({ next: { next_objective_id: "o-k3", reason_code: "continue" }, objectives: [] });
    if (path === "/courses/C1/learning/structure") return json(structure);
    if (path === "/courses/C1/learning/readiness") {
      const objective = url.searchParams.get("objective_id") ?? "o-k3";
      const target = { concept_id: objective.slice(2), objective_id: objective, label: { en: "Random forests", ar: "الغابات العشوائية" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing" };
      return json({ target, prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null, reason_code: "ready", reason: "", can_proceed: true });
    }
    if (path === "/courses/C1/learning/next") return json({ concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" }, activity: "practice", reason_code: "continue", reason: "", needs_prerequisite_check: false, remediation_required: false, can_proceed: true, original_target: { concept_id: "k3", objective_id: "o-k3", label: { en: "Random forests", ar: "الغابات العشوائية" } }, reactive: false });
    if (path === "/courses/C1/learning/teaching" && request.method() === "GET") return json({ session: saved });
    if (path === "/courses/C1/learning/teaching" && request.method() === "POST") { saved = session(); return json({ session: saved }, 201); }
    if (path === "/courses/C1/learning/teaching/studio-session/actions" && request.method() === "POST" && saved) {
      if (body?.action === "interact") {
        const updated = applyCanvasInteraction(saved.canvas as ComposableTeachingCanvas, String(body.component_id), Number(body.value));
        if (updated) saved = { ...saved, canvas: updated, updated_at: "2026-12-07T10:01:00Z" };
      } else if (body?.action === "ask") {
        saved = { ...saved, pending_question: String(body.text), turns: [...saved.turns, { role: "student", kind: "ask", text: String(body.text) }], updated_at: "2026-12-07T10:02:00Z" };
      } else if (body?.action === "return") {
        saved = { ...saved, pending_question: undefined, turns: [...saved.turns, { role: "teacher", kind: "return", text: "Return to the objective." }], updated_at: "2026-12-07T10:03:00Z" };
      }
      return json({ session: saved });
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
  await expect(teacher.getByText("A function maps each input to an output.")).toBeVisible();
  await expect(teacher.getByText("Approach: Interactive experiment · Next: Investigate")).toBeVisible();
  await expect(teacher.getByText("Next: Investigate")).toBeVisible();
  await expect(teacher.getByText("Course sources: e1")).toBeVisible();
  await expect(page.getByText("Development preview · scripted teaching content, not live AI")).toHaveCount(0);

  const slider = teacher.getByRole("slider");
  await slider.press("End");
  await expect(teacher.getByText("f(10) = 20")).toBeVisible();
  await expect(teacher.getByRole("img", { name: "Graph: (0, 0); (10, 20)" })).toBeVisible();
  await expect.poll(() => seen.some(call => call.path.endsWith("/actions") && call.body?.action === "interact" && call.body.value === 10)).toBe(true);

  await page.reload();
  await expect(teacher.getByText("f(10) = 20")).toBeVisible();
  await expect.poll(() => seen.filter(call => call.method === "GET" && call.path === "/courses/C1/learning/teaching").length).toBeGreaterThan(1);
  await teacher.getByRole("button", { name: "Interrupt with a question" }).click();
  await teacher.getByRole("textbox", { name: "Ask the teacher" }).fill("Why does the output double?");
  await teacher.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(teacher.getByText("Open teaching question: Why does the output double?")).toBeVisible();
  await expect.poll(() => seen.some(call => call.body?.action === "ask" && call.body.text === "Why does the output double?")).toBe(true);
  await teacher.getByRole("button", { name: "Return to objective" }).click();
  await expect.poll(() => seen.some(call => call.body?.action === "return")).toBe(true);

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
  await page.getByRole("button", { name: "Midnight theme" }).click();
  const darkCanvas = await shell.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(darkCanvas).not.toBe(lightCanvas);

  await expect(page.getByRole("button", { name: "Roadmap", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Roadmap", exact: true }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "roadmap");
  await page.getByRole("button", { name: "Chat / Content" }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "support");
  await page.getByRole("button", { name: "Learning", exact: true }).click();
  await expect(shell.locator(":scope > div[data-panel]")).toHaveAttribute("data-panel", "learning");
  await expect(page.getByRole("region", { name: "Interactive teacher" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});