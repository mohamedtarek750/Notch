import { expect, test, type Page } from "@playwright/test";

const me = { id: "s", role: "student", name: { en: "Test person", ar: "شخص الاختبار" }, courses: [{ course_id: "C1", access_role: "student", consent: "active" }] };
const course = { id: "C1", code: "ML 301", title: { en: "Machine Learning", ar: "تعلم الآلة" } };
const node = (id: string, en: string, state: "completed" | "available" | "locked", prerequisite_ids: string[] = []) => ({
  concept_id: id, objective_id: `o-${id}`, label: { en, ar: `${en} ar` }, p_mastery: 0.2, n_evidence: 1,
  evidence_band: "developing", state, scope: "course", prerequisite_ids, sub_concepts: [],
});
const structure = {
  release_id: "r1",
  lectures: [{ key: "L1", title: "Lecture 1", concepts: [
    node("k1", "Artificial Intelligence", "completed"),
    node("k2", "Machine Learning", "available", ["k1"]),
    node("k3", "Deep Learning", "locked", ["k2"]),
  ] }],
  unassigned: [],
};

async function mockApi(page: Page) {
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace("/api/v1", "");
    const json = (body: unknown) => route.fulfill({ status: 200, json: body });
    if (p === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (p === "/me") return json(me);
    if (p === "/courses") return json({ items: [course], next_cursor: null });
    if (p === "/courses/C1/learning/structure") return json(structure);
    const objective = url.searchParams.get("objective_id") ?? "o-k2";
    const target = { concept_id: objective.slice(2), objective_id: objective, label: { en: "x", ar: "x" }, p_mastery: 0.2, n_evidence: 1, evidence_band: "developing" };
    if (p === "/courses/C1/learning/readiness") return json({ target, prerequisites: [], warning_level: null, recommended_action: "proceed", remediation_target: null, reason_code: "ready", reason: "", can_proceed: true });
    if (p === "/courses/C1/learning/next") return json({ ...target, activity: "practice", reason_code: "continue", reason: "", needs_prerequisite_check: false, remediation_required: false, can_proceed: true, original_target: target, reactive: false });
    return route.fulfill({ status: 404, json: { code: "not_mocked" } });
  });
}

test("the learning page shows the course as a route with position, prerequisites and what a concept unlocks", async ({ page }) => {
  await mockApi(page);
  await page.goto("/student/courses/C1/lectures/L1");
  const stops = page.getByTestId("route-stop");
  await expect(stops).toHaveCount(3);
  await expect(stops.nth(0)).toHaveAttribute("data-state", "completed");
  await expect(stops.nth(1)).toHaveAttribute("data-ready", "true");
  await expect(stops.nth(2)).toHaveAttribute("data-state", "locked");
  await expect(stops.nth(2)).toContainText("Builds on: Machine Learning");
  // Opens on the first concept that is not completed, with its place on the route.
  await expect(page.getByRole("heading", { name: "Machine Learning", exact: true, level: 2 })).toBeVisible();
  await expect(page.getByTestId("route-position")).toContainText("Step 2 of 3");
  await expect(page.getByTestId("route-unlocks")).toContainText("Deep Learning");
  // A locked stop stays selectable (it only warns).
  await stops.nth(2).getByTestId("nav-concept").click();
  await expect(page.getByRole("heading", { name: "Deep Learning", exact: true, level: 2 })).toBeVisible();
  // The plain list stays available.
  await page.getByTestId("nav-view-list").click();
  await expect(page.getByTestId("route-stop")).toHaveCount(0);
  await expect(page.getByTestId("nav-concept")).toHaveCount(3);
  await page.screenshot({ path: "test-results/route-list.png", fullPage: true });
  await page.getByTestId("nav-view-route").click();
  await page.screenshot({ path: "test-results/route-view.png", fullPage: true });
});
