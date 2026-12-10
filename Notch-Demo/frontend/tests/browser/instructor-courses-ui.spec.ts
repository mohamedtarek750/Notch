import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";

const captureQa = process.env.CAPTURE_QA === "1";
const qaPath = "qa/instructor-courses";
if (captureQa) mkdirSync(qaPath, { recursive: true });

test("shared theme toggle is one click and persists after refresh", async ({ page }) => {
  await page.goto("/instructor/courses");
  const toggle = page.getByRole("button", { name: "Switch to light mode" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle.locator("svg.lucide-sun")).toHaveCSS("opacity", "1");
  await expect(toggle.locator("svg.lucide-moon")).toHaveCSS("opacity", "0");
  await expect(page.locator("select[aria-label='Appearance']")).toHaveCount(0);
  await toggle.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Switch to light mode");
  await page.mouse.move(0, 0);
  if (captureQa) await page.screenshot({ path: `${qaPath}/instructor-courses-en-dark-1440.png`, fullPage: true });
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
  const darkToggle = page.getByRole("button", { name: "Switch to dark mode" });
  await expect(darkToggle).toHaveAttribute("aria-pressed", "false");
  await expect(darkToggle.locator("svg.lucide-moon")).toHaveCSS("opacity", "1");
  await expect(darkToggle.locator("svg.lucide-sun")).toHaveCSS("opacity", "0");
  if (captureQa) await page.screenshot({ path: `${qaPath}/instructor-courses-en-light-1440.png`, fullPage: true });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
});

test("shared appearance control works on Student Portal and landing entry points", async ({ page }) => {
  for (const route of ["/student/courses"]) {
    await page.goto(route);
    if (route === "/student/courses") {
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      for (let step = 0; step < 3; step++) {
        await dialog.getByRole("radio").first().check();
        await dialog.getByRole("button", { name: step === 2 ? "Create my learning space" : "Continue", exact: true }).click();
      }
      await expect(dialog).toHaveCount(0);
    }
    const light = page.getByRole("button", { name: "Switch to light mode" }).first();
    await expect(light).toBeVisible();
    await light.click();
    await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
    await page.getByRole("button", { name: "Switch to dark mode" }).first().click();
    await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme", "light");
  }
  await page.route("http://127.0.0.1:3070/**", route => route.abort());
  await page.goto("/student/personalized-learning?fixtureProfile=0");
  const workspaceTheme = page.getByRole("region", { name: "Personalized learning" }).getByRole("button", { name: "Switch to light mode" });
  await expect(workspaceTheme).toBeVisible();
  await workspaceTheme.click();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to dark appearance" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme", "light");
  await page.getByRole("button", { name: "Switch to light appearance" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
  await page.getByRole("button", { name: "Switch to dark appearance" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme", "light");
});

test("instructor courses search, sort, manage navigation, RTL, and responsive widths work", async ({ page }) => {
  await page.goto("/instructor/courses");
  await expect(page.getByRole("heading", { name: "My Courses" })).toBeVisible();
  await expect(page.getByText("Assigned courses").first()).toBeVisible();
  const cards = page.locator("main article");
  await expect(cards).toHaveCount(3);
  await page.getByRole("combobox", { name: "Sort courses" }).selectOption("code");
  expect((await cards.locator("[dir='ltr']").allTextContents()).length).toBeGreaterThan(0);
  await page.getByRole("textbox", { name: "Search courses" }).fill("CS 101");
  await expect(cards).toHaveCount(1);
  await expect(cards.getByRole("link", { name: "Manage course" })).toHaveAttribute("href", "/instructor/courses/python/progress");
  await cards.getByRole("link", { name: "Manage course" }).click();
  await expect(page).toHaveURL(/\/instructor\/courses\/python\/progress$/);

  await page.goto("/instructor/courses");
  const widths = [1920, 1440, 1280, 1024, 768, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const dimensions = await page.evaluate(() => {
      const main = document.querySelector("main");
      return { scroll: main?.scrollWidth ?? 0, content: main?.clientWidth ?? 0, viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth };
    });
    expect(dimensions.scroll, `course content overflow at ${width}px`).toBeLessThanOrEqual(dimensions.content);
    expect(dimensions.documentWidth, `page overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    if (captureQa) await page.screenshot({ path: `${qaPath}/instructor-courses-en-dark-${width}.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const dimensions = await page.evaluate(() => {
      const main = document.querySelector("main");
      return { scroll: main?.scrollWidth ?? 0, content: main?.clientWidth ?? 0, viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth };
    });
    expect(dimensions.scroll, `light course content overflow at ${width}px`).toBeLessThanOrEqual(dimensions.content);
    expect(dimensions.documentWidth, `light page overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
  }
  await page.getByRole("button", { name: "Switch to dark mode" }).click();

  await page.evaluate(() => {
    const raw = localStorage.getItem("notch-instructor-portal-v1");
    const saved = raw ? JSON.parse(raw) as { state?: Record<string, unknown>; version?: number } : { state: {}, version: 1 };
    saved.state = { ...saved.state, language: "ar" };
    localStorage.setItem("notch-instructor-portal-v1", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "مقرراتي" })).toBeVisible();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const dimensions = await page.evaluate(() => {
      const main = document.querySelector("main");
      return { scroll: main?.scrollWidth ?? 0, content: main?.clientWidth ?? 0, viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth };
    });
    expect(dimensions.scroll, `Arabic course content overflow at ${width}px`).toBeLessThanOrEqual(dimensions.content);
    expect(dimensions.documentWidth, `Arabic page overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    if (captureQa) await page.screenshot({ path: `${qaPath}/instructor-courses-ar-dark-${width}.png`, fullPage: true });
  }
  const rtlThemeToggle = page.getByRole("button", { name: "التبديل إلى المظهر الفاتح" });
  await expect(rtlThemeToggle).toHaveAttribute("title", "التبديل إلى المظهر الفاتح");
  await rtlThemeToggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-notch-theme", "light");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const dimensions = await page.evaluate(() => {
      const main = document.querySelector("main");
      return { scroll: main?.scrollWidth ?? 0, content: main?.clientWidth ?? 0, viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth };
    });
    expect(dimensions.scroll, `Arabic light course content overflow at ${width}px`).toBeLessThanOrEqual(dimensions.content);
    expect(dimensions.documentWidth, `Arabic light page overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    if (captureQa && width === 390) await page.screenshot({ path: `${qaPath}/instructor-courses-ar-light-390.png`, fullPage: true });
    if (captureQa && width === 1440) await page.screenshot({ path: `${qaPath}/instructor-courses-ar-light-1440.png`, fullPage: true });
  }
});
