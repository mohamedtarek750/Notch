import { expect, test } from "@playwright/test";
import { csrfHeaders, signIn } from "./session";

test("same-origin proxy reaches real Django and rejects a login without CSRF", async ({ request }) => {
  expect((await request.get("/api/v1/health")).status()).toBe(200);
  expect((await request.get("/api/v1/me")).status()).toBe(401);
  expect((await request.post("/api/v1/auth/login", { data: {} })).status()).toBe(403);
});

test("real student enrolls, consents, requests a hint, answers and retries without local learning data", async ({ page }) => {
  const me = await signIn(page, "student");
  expect(me.role).toBe("student");
  await page.goto("/student/courses");
  await expect(page.getByRole("heading", { name: /Machine Learning/ })).toBeVisible();
  const enroll = page.getByRole("button", { name: "Enroll", exact: true });
  if (await enroll.count()) await enroll.click();
  const headers = await csrfHeaders(page);
  expect((await page.request.post("/api/v1/courses/CET351/enroll", { headers })).status()).toBe(200);
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(page).toHaveURL(/\/student\/courses\/CET351\/practice$/);
  await expect(page.getByRole("heading", { name: "Practice", exact: true })).toBeVisible();
  const consent = await page.request.post("/api/v1/consent", { headers, data: { course_id: "CET351", action: "accept", form_version: "2026-11" } });
  expect(consent.status()).toBe(200);
  await page.reload();
  const delivered = page.waitForResponse(response => response.url().endsWith("/practice/next"));
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  const deliveryResponse = await delivered;
  expect(deliveryResponse.status()).toBe(200);
  const item = await deliveryResponse.json();
  expect(item).not.toHaveProperty("key");
  expect(item).not.toHaveProperty("feedback");
  await page.getByRole("button", { name: "Hint", exact: true }).click();
  await expect(page.getByText("Think about the role of target labels.", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Supervised learning", exact: true }).check();
  const attempted = page.waitForResponse(response => response.url().endsWith("/attempts"));
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  const answerResponse = await attempted;
  expect(answerResponse.status()).toBe(200);
  const result = await answerResponse.json();
  const body = answerResponse.request().postDataJSON();
  expect(Object.keys(body).sort()).toEqual(["client_sequence", "context", "delivery_id", "selected_option_id"]);
  expect(result.is_correct).toBe(true);
  await expect(page.getByRole("heading", { name: "Correct!", exact: true })).toBeVisible();
  // Feedback is optional in AttemptResult; render exactly what Django supplies.
  if (result.feedback) await expect(page.getByText(result.feedback.en, { exact: true })).toBeVisible();
  const duplicate = await page.request.post("/api/v1/courses/CET351/attempts", { headers, data: body });
  expect(duplicate.status()).toBe(200);
  expect(await duplicate.json()).toMatchObject({ duplicate: true, event_id: result.event_id });
  const forbidden = await page.request.post("/api/v1/courses/CET351/attempts", { headers, data: { ...body, answer: "must not be stored" } });
  expect(forbidden.status()).toBe(400);
  expect((await forbidden.json()).error.code).toBe("forbidden_field");
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key !== "notch-appearance"))).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Start practice", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByLabel("University email")).toBeVisible();
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
});

test("real staff instructor signs in separately and retains instructor course scope", async ({ page }) => {
  const me = await signIn(page, "staff");
  expect(me.role).toBe("instructor");
  expect(me.courses).toContainEqual(expect.objectContaining({ course_id: "CET351", access_role: "instructor", can_publish: true }));
  // The real publisher endpoint validates this body; no invented catalog rows are written.
  expect((await page.request.post("/api/v1/catalog/faculties", { headers: await csrfHeaders(page), data: {} })).status()).toBe(400);
});
