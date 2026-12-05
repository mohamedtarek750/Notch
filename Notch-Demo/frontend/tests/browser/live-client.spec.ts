import { expect, test, type Page } from "@playwright/test";

const name = { en: "Test student", ar: "طالب الاختبار" };
const course = { id: "CET351", code: "CET351", title: { en: "Machine Learning", ar: "تعلم الآلة" }, major_id: "major", prerequisites: [], open_enrollment: true };
const me = { id: "account", role: "student", name, courses: [{ course_id: course.id, access_role: "student", consent: "active" }] };
const item = { delivery_id: "delivery-1", objective_id: "objective", kind: "critique", prompt: { en: "Choose the first wrong step", ar: "اختر الخطوة الخاطئة الأولى" }, steps: [{ id: "step_a", text: { en: "The first step", ar: "الخطوة الأولى" } }, { id: "step_b", text: { en: "The second step", ar: "الخطوة الثانية" } }] };

async function mockApi(page: Page, options: { signedIn?: boolean; consentError?: boolean; expired?: boolean } = {}) {
  let signedIn = options.signedIn ?? true;
  const writes: { path: string; body: Record<string, unknown> | null; csrf: string | undefined }[] = [];
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") writes.push({ path, body: request.postDataJSON(), csrf: request.headers()["x-csrftoken"] });
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/api/v1/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=initial-token; Path=/; SameSite=Lax" } });
    if (path === "/api/v1/auth/login") { signedIn = true; return route.fulfill({ json: me, headers: { "Set-Cookie": "csrftoken=rotated-token; Path=/; SameSite=Lax" } }); }
    if (path === "/api/v1/auth/logout") { signedIn = false; return route.fulfill({ status: 204 }); }
    if (path === "/api/v1/me") return signedIn ? json(options.signedIn === false ? { ...me, courses: [] } : me) : json({ error: { code: "unauthenticated", message: "Please sign in" } }, 401);
    if (path === "/api/v1/courses") return json({ items: [course], next_cursor: null });
    if (path === "/api/v1/catalog/faculties") return json([{ id: "faculty", name: { en: "Engineering", ar: "الهندسة" }, majors: [{ id: "major", name: { en: "Computing", ar: "الحوسبة" } }] }]);
    if (path === "/api/v1/catalog/majors/major/study-map") return json({ terms: [{ label: "Term 1", courses: [course] }] });
    if (path.endsWith("/enroll")) return json(me);
    if (options.expired) { signedIn = false; return json({ error: { code: "unauthenticated", message: "Session expired" } }, 401); }
    if (path.endsWith("/practice/next")) return options.consentError ? json({ error: { code: "consent_required", message: "Consent is required before practice." } }, 409) : json(item);
    if (path.endsWith("/hints")) return json({ hint: { en: "Check the second step", ar: "راجع الخطوة الثانية" }, hint_level: 1, duplicate: false });
    if (path.endsWith("/attempts")) return json({ event_id: "event", is_correct: true, duplicate: false, mastery: 0.75, band: "proficient", feedback: { en: "Well done", ar: "أحسنت" } });
    throw new Error(`Uncontracted request: ${request.method()} ${path}`);
  });
  return writes;
}

test("login, me, catalog hierarchy and enrollment use session/CSRF without local learning persistence", async ({ page }) => {
  const writes = await mockApi(page, { signedIn: false });
  await page.goto("/login");
  await page.getByLabel("University email").fill("student@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Courses", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Machine Learning", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Enroll", exact: true }).click();
  await expect(page.getByRole("link", { name: "Practice", exact: true })).toBeVisible();
  expect(writes.find(w => w.path.endsWith("/auth/login"))?.csrf).toBe("initial-token");
  expect(writes.find(w => w.path.endsWith("/enroll"))?.csrf).toBe("rotated-token");
  await page.getByLabel("Major", { exact: true }).selectOption("major");
  await expect(page.getByText("Term 1", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k !== "notch-appearance"))).toEqual([]);
});

test("practice renders bilingual critique steps, server hints/feedback and no learner text or durations", async ({ page }) => {
  const writes = await mockApi(page);
  await page.goto("/student/courses/CET351/practice");
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.getByText("Choose the first wrong step", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hint", exact: true }).click();
  await expect(page.getByText("Check the second step", { exact: true })).toBeVisible();
  await page.getByLabel("The second step", { exact: true }).check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.getByText("Well done", { exact: true })).toBeVisible();
  await expect(page.getByText("75%", { exact: true })).toBeVisible();
  const body = writes.find(w => w.path.endsWith("/attempts"))!.body!;
  expect(body).toEqual({ delivery_id: "delivery-1", client_sequence: expect.any(Number), selected_option_id: "step_b", context: "practice" });
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(page.getByText("أحسنت", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Start practice", exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k !== "notch-appearance"))).toEqual([]);
});

test("practice surfaces consent-required and expired-session errors", async ({ page }) => {
  await mockApi(page, { consentError: true });
  await page.goto("/student/courses/CET351/practice");
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/consent/i);
  await page.unrouteAll();
  await mockApi(page, { expired: true });
  await page.reload();
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});
