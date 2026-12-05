import { expect, test } from "@playwright/test";

for (const role of ["student", "advisor", "instructor"] as const) {
  test(`${role} signs out and stays on login`, async ({ page }) => {
    let signedIn = true;
    let logoutFails = true;
    await page.route("**/api/v1/**", async route => {
      const path = new URL(route.request().url()).pathname;
      const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
      if (path.endsWith("/auth/csrf")) return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=test; Path=/" } });
      if (path.endsWith("/auth/logout")) { if (logoutFails) return json({ error: { message: "failed" } }, 503); signedIn = false; return route.fulfill({ status: 204 }); }
      if (path.endsWith("/me")) return signedIn ? json({ id: "1", role, name: { en: "Test Account", ar: "حساب تجريبي" }, courses: [] }) : json({ error: { code: "unauthenticated" } }, 401);
      if (path.endsWith("/courses")) return json({ items: [], next_cursor: null });
      return json({ items: [], next_cursor: null });
    });
    await page.goto(`/${role}`);
    await page.getByRole("button", { name: "Account" }).click();
    await expect(page.getByText("Test Account").last()).toBeVisible();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Could not sign out" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${role}`));
    logoutFails = false;
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  });
}

test("expired portal request redirects; wrong password remains on login", async ({ page }) => {
  let expired = false;
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path.endsWith("/auth/csrf")) return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=test; Path=/" } });
    if (path.endsWith("/auth/login")) return json({ error: { code: "invalid_credentials" } }, 401);
    if (path.endsWith("/me")) return expired ? json({ error: { code: "unauthenticated" } }, 401) : json({ id: "1", role: "student", name: { en: "Student", ar: "طالب" }, courses: [] });
    if (path.endsWith("/courses")) { expired = true; return json({ error: { code: "unauthenticated" } }, 401); }
    return json({ items: [] });
  });
  await page.goto("/student/courses");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("University email").fill("student@example.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "email or password is incorrect" })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("student account menu works in Arabic on a dark mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: { id: "1", role: "student", name: { en: "Test Account", ar: "حساب تجريبي" }, courses: [] } });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto("/student");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await page.getByRole("button", { name: "الحساب" }).click();
  await expect(page.getByRole("menuitem", { name: "تسجيل الخروج" })).toBeVisible();
  await expect(page.getByText("حساب تجريبي").last()).toBeVisible();
  await expect(page.getByRole("menu")).toHaveAttribute("dir", "rtl");
});
