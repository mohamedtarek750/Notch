import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.NOTCH_ACTIVITY_LAB_PORT ?? "3066"}`;
const storage = "notch.person2.workspace.fixture";
const evidence = new URL(process.env.NOTCH_HANDOVER ? "../../../../.venv/handover-evidence/"
  : process.env.NOTCH_DESIGN_AUDIT ? "../../../../.venv/design-workspace-evidence/" : "../../../../.venv/workspace-evidence/", import.meta.url);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  let releaseLoading;
  const loading = new Promise((resolve) => { releaseLoading = resolve; });
  await page.route("**/workspace-state", async (route) => {
    await loading;
    await route.continue();
  });
  await page.goto(`${base}/workspace`);
  await expect(page.getByText("Loading your learning experience…")).toBeVisible();
  releaseLoading();
  const picture = async (name) => page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, evidence)), fullPage: true });
  const active = (title) => expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  async function checkTheme(scheme) {
    await expect(page.locator(".workspace-shell")).toHaveCSS("color-scheme", scheme);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check("600 16px Inter"))).toBe(true);
    const ratios = await page.evaluate(() => {
      function lightness(color) {
        const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number);
        return channels.reduce((total, value, i) => {
          const channel = value / 255;
          return total + [0.2126, 0.7152, 0.0722][i] * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
        }, 0);
      }
      const textSelectors = [".synthetic", "#concept-title", ".sequence [aria-current] > span", ".primary"];
      return textSelectors.map((selector) => {
        const node = document.querySelector(selector);
        const fg = lightness(getComputedStyle(node).color);
        let surface = node;
        while (getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
        const bg = lightness(getComputedStyle(surface).backgroundColor);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
    });
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
    console.log(`${scheme} workspace text contrast: ${ratios.map((ratio) => ratio.toFixed(2)).join(", ")}`);
  }
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function profile(id) {
    const control = page.getByLabel("Synthetic profile");
    if (!(await control.isVisible())) await page.getByText("Development controls", { exact: true }).click();
    await control.selectOption(String(id));
    await expect(control).toHaveValue(String(id));
    await expect(page.getByLabel("Learning sequence")).toBeVisible();
    await page.getByText("Development controls", { exact: true }).click();
  }
  async function next() {
    await button("Complete block").click();
    await button("Continue").click();
  }
  async function revealAll(count) {
    for (let i = 0; i < count; i++) await button("Reveal next step").click();
  }

  await active("Visual explanation");
  await checkTheme("light");
  await picture("beginner-visual");
  const plans = new Set([await page.getByLabel("Learning sequence").innerText()]);
  await page.getByRole("combobox", { name: /^Presentation/ }).selectOption("example");
  await active("Worked example");
  await picture("temporary-worked-example");
  await revealAll(2);
  await next();
  await active("Guided exercise");
  await picture("guided-exercise");
  await button("Reveal next step").click();
  await expect(page.getByText("Locate the missed", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Locate the missed", { exact: false })).toBeVisible();
  await button("Review worked example").click();
  await active("Review · Worked example");
  await button("Return to current step").click();
  await active("Guided exercise");
  await revealAll(1);
  await next();
  await active("Practice checkpoint");
  await picture("practice-checkpoint");
  await button("Incorrect independent attempt").click();
  await expect(page.getByText("Mock outcome · Incorrect independent attempt")).toBeVisible();
  await button("Assisted attempt").click();
  await expect(page.getByText("Mock outcome · Assisted attempt")).toBeVisible();
  await button("Correct independent attempt").click();
  await expect(page.getByRole("status").filter({ hasText: "Learning sequence complete" })).toBeVisible();

  await profile(1);
  await active("Worked example");
  plans.add(await page.getByLabel("Learning sequence").innerText());
  await revealAll(2);
  await next();
  await active("Recall simulation");
  const tp = page.getByRole("spinbutton", { name: /True positives/ });
  await tp.focus();
  await tp.press("ArrowUp");
  await expect(page.getByText("Recall · 7/11")).toBeVisible();
  await expect(tp).toBeFocused();
  await expect(tp).toHaveCSS("outline-style", "solid");
  await expect(tp).toHaveCSS("outline-width", "2px");
  await picture("interactive-recall");
  await page.getByText("Development controls", { exact: true }).click();
  await button("Record mock difficulty").click();
  await expect(page.getByText("Recall · 7/11")).toBeVisible();
  await button("Revoke source access").click();
  await expect(page.getByText("This content is currently unavailable.")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await button("Load new release").click();
  await active("Worked example");

  await profile(2);
  await active("Explanation");
  plans.add(await page.getByLabel("Learning sequence").innerText());
  await picture("advanced-concise");
  await button("Request another explanation").click();
  await expect(page.getByText(/An alternative is awaiting review/)).toBeVisible();
  await active("Explanation");
  await picture("pending-fallback");
  await profile(3);
  await active("Visual explanation");
  plans.add(await page.getByLabel("Learning sequence").innerText());
  await page.getByText("Development controls", { exact: true }).click();
  await expect(page.getByText("Saved presentation · unknown")).toBeVisible();
  await picture("cold-start");
  await profile(4);
  await active("Visual explanation");
  await next();
  await active("Guided exercise");
  await button("Reveal next step").click();
  await button("Open prerequisite review").click();
  await active("Identify actual positives");
  await picture("remediation");
  await revealAll(1);
  await next();
  await button("Correct independent attempt").click();
  await button("Mock clearance · Return to recall").click();
  await active("Calculate recall");
  await expect(page.getByText("Locate the missed", { exact: false })).toBeVisible();
  await picture("remediation-return");
  await profile(5);
  await active("Worked example");
  plans.add(await page.getByLabel("Learning sequence").innerText());
  expect(plans.size).toBeGreaterThanOrEqual(3);

  await button("Dark mode").click();
  await expect(page.locator("[data-notch-theme]")).toHaveAttribute("data-notch-theme", "dark");
  await checkTheme("dark");
  await picture("dark-mode");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Light mode").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await picture("mobile");
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ version: 99, token: "obsolete" })), storage);
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("obsolete");
  await page.getByText("Development controls", { exact: true }).click();
  await button("Start new fixture").click();
  await active("Visual explanation");
  await page.evaluate((key) => localStorage.setItem(key, "{"), storage);
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("invalid");
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Learning plan" })).toBeVisible();
  console.log("Workspace Chromium checks passed (desktop and mobile).");
} finally {
  await browser.close();
}
