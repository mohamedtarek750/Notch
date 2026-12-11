import { expect, test, type Page, type Locator } from "@playwright/test";

declare global {
  interface Window {
    __notchInitialSidebar?: Element | null;
  }
}

async function measureNavigation(
  page: Page,
  label: string,
  action: () => Promise<void>,
  target: Locator,
) {
  const start = await page.evaluate(() => performance.now());
  await action();
  await expect(target).toBeVisible();
  const elapsed = await page.evaluate((startedAt) => performance.now() - startedAt, start);
  const sidebarPreserved = await page.evaluate(
    () => window.__notchInitialSidebar === document.querySelector("aside[data-collapsed]"),
  );
  console.log(`NAV_METRIC ${label} ${elapsed.toFixed(1)}ms sidebarPreserved=${sidebarPreserved}`);
  return { elapsed, sidebarPreserved };
}

test("production instructor navigation, course creation types, and responsive shell", async ({ page }) => {
  await page.goto("/instructor/courses");
  await expect(page.getByRole("heading", { name: "My Courses" }).first()).toBeVisible();
  await page.evaluate(() => {
    window.__notchInitialSidebar = document.querySelector("aside[data-collapsed]");
  });

  const theme = page.getByRole("button", { name: "Switch to light mode" });
  await theme.click();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme", "light");

  const nav = page.getByRole("navigation", { name: "Portals" });
  const dashboard = page.locator("main h1").first();
  const analytics = page.locator("main h1").first();
  const settings = page.getByRole("heading", { name: "Settings & Permissions" });
  const measured = [] as { label: string; durationMs: number; sidebarPreserved: boolean }[];
  for (const item of [
    { label: "Instructor Home", link: "Home", target: dashboard },
    { label: "My Courses", link: "My Courses", target: page.getByRole("heading", { name: "My Courses" }).first() },
    { label: "Learning Analytics", link: "Learning Analytics", target: analytics },
    { label: "Settings", link: "Settings", target: settings },
    { label: "My Courses repeat", link: "My Courses", target: page.getByRole("heading", { name: "My Courses" }).first() },
  ]) {
    const result = await measureNavigation(
      page,
      item.label,
      async () => nav.getByRole("link", { name: item.link, exact: true }).click(),
      item.target,
    );
    measured.push({ label: item.label, durationMs: result.elapsed, sidebarPreserved: result.sidebarPreserved });
  }

  const manage = page.getByRole("link", { name: "Manage course" }).first();
  const courseResult = await measureNavigation(
    page,
    "Course progress",
    () => manage.click(),
    page.getByRole("navigation", { name: "Course navigation" }),
  );
  measured.push({ label: "Course progress", durationMs: courseResult.elapsed, sidebarPreserved: courseResult.sidebarPreserved });

  const tabs = page.getByRole("navigation", { name: "Course navigation" });
  for (const tab of ["Announcements", "Lectures", "Labs", "Coursework"]) {
    const result = await measureNavigation(
      page,
      `Course tab ${tab}`,
      () => tabs.getByRole("link", { name: tab, exact: true }).click(),
      tabs.locator('a[aria-current="page"]', { hasText: tab }),
    );
    measured.push({ label: `Course tab ${tab}`, durationMs: result.elapsed, sidebarPreserved: result.sidebarPreserved });
  }

  for (const item of [
    { kind: "Quiz", heading: /Create quiz/i, title: "Quiz title", expectedSettings: true },
    { kind: "Assessment", heading: /Create assessment/i, title: "Assessment title", expectedSettings: true },
    { kind: "Assignment", heading: /Create assignment/i, title: "Assignment title", expectedSettings: false },
  ]) {
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const createResult = await measureNavigation(
      page,
      `Create ${item.kind}`,
      () => page.getByRole("menuitem", { name: item.kind, exact: true }).click(),
      page.getByRole("heading", { name: item.heading }),
    );
    measured.push({ label: `Create ${item.kind}`, durationMs: createResult.elapsed, sidebarPreserved: createResult.sidebarPreserved });
    await expect(page.getByLabel(item.title)).toBeVisible();
    if (item.expectedSettings) {
      await page.getByLabel(item.title).fill(`Performance test ${item.kind}`);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByLabel("Time limit (minutes)")).toBeVisible();
      await expect(page.getByLabel("Allowed attempts")).toBeVisible();
      page.once("dialog", dialog => dialog.accept());
      await page.getByRole("link", { name: "Coursework", exact: true }).click();
      await expect(page.getByRole("tablist", { name: "Coursework sections" })).toBeVisible();
    } else {
      await page.getByLabel(item.title).fill(`Performance test ${item.kind}`);
      await page.getByLabel("Instructions for students").fill("Production browser check.");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByLabel("Time limit (minutes)")).toHaveCount(0);
      page.once("dialog", dialog => dialog.accept());
      await page.getByRole("link", { name: "Coursework", exact: true }).click();
      await expect(page.getByRole("tablist", { name: "Coursework sections" })).toBeVisible();
    }
  }

  await page.goBack();
  await expect(page.getByRole("heading", { name: /Create assignment/i })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("tablist", { name: "Coursework sections" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/instructor/courses");
  await expect(page.getByRole("heading", { name: "My Courses" }).first()).toBeVisible();
  const mobile = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    cardBounds: Array.from(document.querySelectorAll("main article")).map(card => {
      const rect = card.getBoundingClientRect();
      return { left: rect.left, right: rect.right, height: rect.height };
    }),
  }));
  expect(mobile.documentWidth).toBeLessThanOrEqual(mobile.viewportWidth);
  expect(mobile.cardBounds.length).toBeGreaterThan(0);
  expect(mobile.cardBounds.every(card => card.left >= 0 && card.right <= mobile.viewportWidth)).toBe(true);
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const rtlWidth = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    cardBounds: Array.from(document.querySelectorAll("main article")).map(card => {
      const rect = card.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }),
  }));
  expect(rtlWidth.documentWidth).toBeLessThanOrEqual(rtlWidth.viewportWidth);
  expect(rtlWidth.cardBounds.every(card => card.left >= 0 && card.right <= rtlWidth.viewportWidth)).toBe(true);
  console.log(`NAV_METRIC SUMMARY ${JSON.stringify(measured)}`);
});
