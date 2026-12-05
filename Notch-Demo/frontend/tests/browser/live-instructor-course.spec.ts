import { expect, test, type Page } from "@playwright/test";

const name = { en: "Test person", ar: "شخص الاختبار" };
const me = { id: "i", role: "instructor", name, courses: [{ course_id: "C1", access_role: "instructor", consent: "none", can_review: true, can_publish: true }] };
const course = { id: "C1", code: "ML 301", title: { en: "Machine Learning", ar: "تعلم الآلة" } };
const dashboard = {
  course_id: "C1", students: 10,
  objectives: [
    { objective_id: "o1", title: { en: "Linear regression", ar: "الانحدار الخطي" }, mean_mastery: 0.8, bands: {} },
    { objective_id: "o2", title: { en: "Decision trees", ar: "أشجار القرار" }, mean_mastery: 0.4, bands: {} },
  ],
  at_risk: [
    { student_id: "s1", name: { en: "Student One", ar: "طالب ١" }, reason_code: "stuck" },
    { student_id: "s2", name: { en: "Student Two", ar: "طالب ٢" }, reason_code: "inactive" },
  ],
};
const materials = { items: [
  { id: "m1", title: "Lecture 1 slides", role: "instructor", status: "published", page_count: 12, pages: [] },
  { id: "m2", title: "Lecture 2 notes", role: "instructor", status: "ready", page_count: 4, pages: [{ id: "p1", page: 1, status: "pending" }] },
  { id: "m3", title: "Course textbook", role: "umbrella", status: "published", page_count: 300, pages: [] },
], next_cursor: null };

async function mockApi(page: Page) {
  await page.route("**/api/v1/**", async route => {
    const p = new URL(route.request().url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (p === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (p === "/me") return json(me);
    if (p === "/courses") return json({ items: [{ ...course, can_review: true, can_publish: true }], next_cursor: null });
    if (p === "/courses/C1/dashboard") return json(dashboard);
    if (p === "/courses/C1/materials") return json(materials);
    if (p === "/courses/C1/announcements") return json({ items: [], next_cursor: null });
    return json({ code: "not_mocked" }, 404);
  });
}

test("live instructor course keeps the original tabs with class progress from the dashboard", async ({ page }) => {
  await mockApi(page);
  await page.goto("/instructor/courses/C1");
  const nav = page.getByRole("navigation", { name: "Course navigation" }).first();
  for (const tab of ["Progress", "Announcements", "Lectures", "Labs"]) await expect(nav.getByRole("link", { name: tab, exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "More" })).toBeVisible();
  await expect(page.getByText("Class mastery by concept")).toBeVisible();
  await expect(page.getByText("Decision trees", { exact: true })).toBeVisible();
  await expect(page.getByText("Student One", { exact: true })).toBeVisible();

  await nav.getByRole("button", { name: "More" }).click();
  for (const item of ["Submissions", "Grades", "Extra Materials"]) await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  await page.keyboard.press("Escape");

  await nav.getByRole("link", { name: "Lectures", exact: true }).click();
  await expect(page).toHaveURL(/\/instructor\/courses\/C1\/lectures$/);
  await expect(page.getByRole("heading", { name: "Lecture 1 slides" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lecture 2 notes" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Course textbook" })).toHaveCount(0);

  await page.goto("/instructor/courses/C1/materials");
  await expect(page.getByRole("heading", { name: "Course textbook" })).toBeVisible();
  await page.goto("/instructor/courses/C1/labs");
  await expect(page.getByText("No labs are published for this course yet.")).toBeVisible();
  await page.goto("/instructor/courses/C1/announcements");
  await expect(page.getByRole("button", { name: "New announcement" })).toBeVisible();
});
