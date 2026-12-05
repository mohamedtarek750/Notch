import { expect, test, type Page } from "@playwright/test";

const name = { en: "Test person", ar: "شخص الاختبار" };
const me = { id: "s", role: "student", name, courses: [{ course_id: "C1", access_role: "student", consent: "active" }] };
const course = { id: "C1", code: "ML 301", title: { en: "Machine Learning", ar: "تعلم الآلة" } };
const node = (id: string, en: string, state: "completed" | "available" | "locked") => ({
  concept_id: id, objective_id: `o-${id}`, label: { en, ar: `${en} ar` }, p_mastery: 0.2, n_evidence: 1,
  evidence_band: "developing", state, scope: "course", prerequisite_ids: [], sub_concepts: [],
});
const structure = {
  release_id: "r1",
  recent_practice_objective_id: "o-k2",
  lectures: [
    { key: "L1", title: "Lecture 1: Regression", concepts: [node("k1", "Linear regression", "completed")] },
    { key: "L2", title: "Lecture 2: Trees", concepts: [node("k2", "Decision trees", "completed"), node("k3", "Random forests", "available")] },
  ],
  unassigned: [],
};
const path = { next: { next_objective_id: "o-k3", reason_code: "continue" }, objectives: [
  { objective: { id: "o-k1", title: { en: "Linear regression", ar: "الانحدار الخطي" } }, mastery: 0.9, unlocked: true },
  { objective: { id: "o-k3", title: { en: "Random forests", ar: "الغابات العشوائية" } }, mastery: 0.4, unlocked: true },
] };

/** Mocks only the contracted reads; every request path is recorded. */
async function mockApi(page: Page) {
  const seen: string[] = [];
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname.replace("/api/v1", "");
    seen.push(`${request.method()} ${p}${url.search}`);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (p === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (p === "/me") return json(me);
    if (p === "/courses") return json({ items: [course], next_cursor: null });
    if (p === "/courses/C1/path") return json(path);
    if (p === "/courses/C1/announcements") return json({ items: [], next_cursor: null });
    if (p === "/courses/C1/learning/structure") return json(structure);
    const objective = url.searchParams.get("objective_id") ?? "o-k3";
    const target = { concept_id: objective.slice(2), objective_id: objective, label: { en: "x", ar: "x" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing" };
    if (p === "/courses/C1/learning/readiness") return json({ target, prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null, reason_code: "ready", reason: "", can_proceed: true });
    if (p === "/courses/C1/learning/next") return json({ ...target, label: target.label, activity: "practice", reason_code: "continue", reason: "", needs_prerequisite_check: false, remediation_required: false, can_proceed: true, original_target: target, reactive: false });
    return json({ code: "not_mocked" }, 404);
  });
  return seen;
}

test("live course keeps the original tabs; Lectures open the learning page for that lecture and lead back", async ({ page }) => {
  const seen = await mockApi(page);
  await page.goto("/student/courses/C1");
  const nav = page.getByRole("navigation", { name: "Course navigation" }).first();
  for (const tab of ["Progress", "Announcements", "Lectures", "Labs"]) await expect(nav.getByRole("link", { name: tab, exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "More" })).toBeVisible();
  // Progress is the course-progress view from GET /path, not the learning page.
  await expect(page.getByText("Your knowledge, taking shape")).toBeVisible();
  await expect(page.getByTestId("learning-workspace")).toHaveCount(0);

  await nav.getByRole("button", { name: "More" }).click();
  for (const item of ["Submissions", "Grades", "Extra Materials"]) await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  await page.keyboard.press("Escape");

  await nav.getByRole("link", { name: "Lectures", exact: true }).click();
  await expect(page).toHaveURL(/\/student\/courses\/C1\/lectures$/);
  await expect(page.getByRole("heading", { name: "Lecture 1: Regression" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lecture 2: Trees" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View lesson" })).toHaveAttribute("href", "/student/courses/C1/lectures/L1");
  await expect(page.getByRole("link", { name: "Return to recent practice" })).toHaveAttribute("href", "/student/courses/C1/lectures/L2?objective=o-k2");
  await page.getByRole("link", { name: "Continue learning" }).click();

  await expect(page).toHaveURL(/\/student\/courses\/C1\/lectures\/L2/);
  await expect(page.getByTestId("learning-workspace")).toBeVisible();
  // Opens on the lecture's first concept that is not completed yet.
  await expect(page.getByRole("heading", { name: "Random forests", level: 2 })).toBeVisible();
  await expect.poll(() => seen).toContain("GET /courses/C1/learning/readiness?objective_id=o-k3");

  await page.getByRole("link", { name: "Back to lectures" }).click();
  await expect(page).toHaveURL(/\/student\/courses\/C1\/lectures$/);
  await expect(page.getByRole("heading", { name: "Lecture 2: Trees" })).toBeVisible();
});

test("live tabs without a student endpoint show an empty state, not demo data", async ({ page }) => {
  await mockApi(page);
  await page.goto("/student/courses/C1/labs");
  await expect(page.getByText("No labs are published for this course yet.")).toBeVisible();
  await page.goto("/student/courses/C1/grades");
  await expect(page.getByText("No grades are published for this course yet.")).toBeVisible();
});

test("old learning-page links on Progress still open the learning page", async ({ page }) => {
  await mockApi(page);
  await page.goto("/student/courses/C1/progress?concept=k1");
  await expect(page.getByTestId("learning-workspace")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Linear regression", level: 2 })).toBeVisible();
});

test("workspace tutor binds a question to the released objective and reports consent denial", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await mockApi(page);
  await page.route("**/api/v1/courses/C1/tutor", route => route.fulfill({
    status: 202, json: { id: "test-tutor", kind: "tutor_answer", status: "queued" },
  }));
  await page.route("**/api/v1/jobs/test-tutor", route => route.fulfill({
    status: 409, json: { error: { code: "consent_required" } },
  }));
  await page.goto("/student/courses/C1/progress?concept=k1");

  const tutor = page.getByRole("region", { name: "Tutor", exact: true });
  await tutor.getByRole("textbox", { name: /Ask about this objective: Linear regression/ }).fill("What does the slope represent?");
  const submitted = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/courses/C1/tutor"));
  await tutor.getByRole("button", { name: "Send question" }).click();
  expect((await submitted).postDataJSON()).toMatchObject({
    purpose: "official", objective_id: "o-k1", question: "What does the slope represent?",
  });
  await expect(tutor.getByRole("alert")).toHaveText("Active course consent is required to use the tutor.");
});

test("account preferences persist via the live API while the tutor's style override stays temporary", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await mockApi(page);
  let preferences = {};
  await page.route("**/api/v1/me", route => route.fulfill({ json: { ...me, preferences } }));
  await page.route("**/api/v1/me/preferences", async route => {
    expect(route.request().method()).toBe("PUT");
    preferences = route.request().postDataJSON();
    await route.fulfill({ json: preferences });
  });
  await page.goto("/student/st3");
  await page.getByLabel("Preferred presentation").selectOption("steps");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
  expect(preferences).toEqual({ presentation: "steps" });

  await page.goto("/student/courses/C1/progress?concept=k1");
  const tutor = page.getByRole("region", { name: "Tutor", exact: true });
  const style = tutor.getByRole("combobox");
  await expect(style).toHaveValue("step_by_step");
  await style.selectOption("worked_example");
  await expect(style).toHaveValue("worked_example");
  await page.goto("/student/st18");
  await expect(page.getByLabel("Preferred presentation")).toHaveValue("steps");
});
