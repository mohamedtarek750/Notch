import { expect, test } from "@playwright/test";
import { csrfHeaders, signIn } from "./session";

test("real advisor identity cannot publish catalog structure, enroll or submit practice", async ({ page }) => {
  const me = await signIn(page, "advisor");
  expect(me.role).toBe("advisor");
  expect(me.courses.every((course: { access_role: string }) => course.access_role !== "instructor")).toBe(true);
  const headers = await csrfHeaders(page);
  for (const endpoint of ["/catalog/faculties", "/catalog/majors", "/courses/CET351/enroll", "/courses/CET351/practice/next"]) {
    const response = await page.request.post(`/api/v1${endpoint}`, { headers, data: {} });
    expect(response.status(), endpoint).toBe(404);
  }
});

test("advisor demo screens stay isolated under live mode while the real session remains advisor-only", async ({ page }) => {
  await signIn(page, "advisor");
  await page.goto("/advisor/ad2");
  await expect(page.locator("h1:visible")).toBeVisible();
  await expect(page.getByRole("link", { name: /Instructor/ })).toHaveCount(0);
  expect((await (await page.request.get("/api/v1/me")).json()).role).toBe("advisor");
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key !== "notch-appearance"))).toEqual([]);
});
