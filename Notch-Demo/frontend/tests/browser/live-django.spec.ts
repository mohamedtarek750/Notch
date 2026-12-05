import { expect, test, type Page } from "@playwright/test";

// Accounts and content come from tests/live/seed_django.py (task database only).
const PASSWORD = "Live-browser-test-9271";
const accounts = { student: `student.${process.env.T09B_RUN}@example.test`, instructor: "instructor.t09b@example.test", advisor: "advisor.t09b@example.test" } as const;

async function signIn(page: Page, role: keyof typeof accounts, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("University email").fill(accounts[role]);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k !== "notch-appearance"));
// The dev server compiles portal routes on their first navigation.
const portalNavigation = { timeout: 25_000 };

test("a wrong password shows an error and stays on the login form", async ({ page }) => {
  await signIn(page, "student", "not-the-password");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/incorrect/i);
  await expect(page).toHaveURL(/\/login$/);
});

test("student: home opens the course, practice grades through Django, and learning data stays out of localStorage", async ({ page }) => {
  await signIn(page, "student");
  await expect(page).toHaveURL(/\/student$/, portalNavigation);
  await page.getByRole("link", { name: /Browser test course.*Open course/i }).click();
  await expect(page.getByRole("heading", { name: "Your knowledge, taking shape" })).toBeVisible(portalNavigation);
  await expect(page.getByText("First objective", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Second objective", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Continue learning", exact: true }).click();
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.getByText("Pick the right answer", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Option A$/ }).click();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correct!" })).toBeVisible();
  expect(await storedKeys(page)).toEqual([]);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("student cannot open instructor or advisor screens", async ({ page }) => {
  await signIn(page, "student");
  await expect(page).toHaveURL(/\/student$/, portalNavigation);
  await page.goto("/instructor/semester");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This area is for instructors.");
  await page.goto("/advisor/ad2");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/not available for your role/i);
});

test("instructor: settings are saved and persisted by Django; Semester Preparation and review queue screens render", async ({ page }) => {
  await signIn(page, "instructor");
  await expect(page).toHaveURL(/\/instructor$/, portalNavigation);
  await page.goto("/instructor/semester");
  await expect(page.getByRole("heading", { name: "Prepare your course." })).toBeVisible();
  await page.goto("/instructor/settings");
  await expect(page.getByRole("heading", { name: "AI tutor style" })).toBeVisible(portalNavigation);
  await page.getByLabel("Hints only").check();
  await page.getByRole("button", { name: "Save tutor style", exact: true }).click();
  await expect(page.getByText("Tutor style saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Hints only")).toBeChecked();
  await page.getByLabel("Hints, then the answer").check();
  await page.getByRole("button", { name: "Save tutor style", exact: true }).click();
  await expect(page.getByText("Tutor style saved.")).toBeVisible();
  await page.getByRole("link", { name: "Pending Approvals", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Everything waiting for your decision." })).toBeVisible(portalNavigation);
  expect(await storedKeys(page)).toEqual([]);
});

test("advisor: login lands on the real caseload with the assigned student and no instructor capabilities", async ({ page }) => {
  await signIn(page, "advisor");
  await expect(page).toHaveURL(/\/advisor\/ad2$/, portalNavigation);
  await expect(page.getByRole("heading", { name: "Your caseload", exact: true })).toBeVisible(portalNavigation);
  await expect(page.getByRole("main").getByText(`Test student ${process.env.T09B_RUN}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Materials", exact: true })).toHaveCount(0);
  await page.goto("/instructor/settings");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This area is for instructors.");
});
