import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const port = process.env.NOTCH_ACTIVITY_LAB_PORT ?? "3064";
const evidence = new URL(process.env.NOTCH_HANDOVER ? "../../../../.venv/handover-lab-evidence/"
  : process.env.NOTCH_DESIGN_AUDIT ? "../../../../.venv/design-lab-evidence/" : "../../../../.venv/activity-lab-evidence/", import.meta.url);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch();

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(`http://127.0.0.1:${port}/`);
  await expect(page.getByRole("heading", { name: "Calculate recall" })).toBeVisible();
  const revision = page.getByLabel("Eligible fixture revision");
  await expect(revision.locator("option")).toHaveCount(6);
  const select = async (id) => revision.selectOption(id);
  const picture = async (name) => page.screenshot({ path: fileURLToPath(new URL(name, evidence)), fullPage: true });

  await expect(page.getByRole("figure")).toContainText("Actual positives split");
  await picture("visual-explanation.png");
  await select("lab-recall-v1");
  await expect(page.getByRole("table", { name: "Confusion matrix" })).toBeVisible();
  await expect(page.getByText("Recall · 3/5")).toBeVisible();
  await picture("guided-recall.png");
  const tp = page.getByRole("spinbutton", { name: /True positives/ });
  await tp.focus();
  await tp.press("ArrowUp");
  await expect(page.getByText("Recall · 7/11")).toBeVisible();
  await expect(tp).toBeFocused();
  const saved = await page.getByLabel("Serialized snapshot").textContent();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Recall · 3/5")).toBeVisible();
  await page.getByLabel("Snapshot to restore").fill(saved);
  await page.getByRole("button", { name: "Restore snapshot" }).click();
  await expect(page.getByText("Recall · 7/11")).toBeVisible();
  await page.getByLabel("Snapshot to restore").fill(JSON.stringify({ ...JSON.parse(saved), templateVersion: 99 }));
  await page.getByRole("button", { name: "Restore snapshot" }).click();
  await expect(page.getByRole("alert")).toContainText("incompatible");

  await page.getByLabel("Presentation mode").selectOption("challenge");
  await expect(page.getByText("Recall hidden")).toBeVisible();
  await expect(page.getByText("Recall · 3/5")).toHaveCount(0);
  await picture("challenge-recall.png");
  await page.getByLabel("Numerator").fill("3");
  await page.getByLabel("Denominator").fill("5");
  await page.getByRole("button", { name: "Check prediction" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Prediction matches" })).toBeVisible();

  await page.getByLabel("Presentation mode").selectOption("exploratory");
  await expect(page.getByText("Recall · 3/5")).toBeVisible();
  await tp.fill("0");
  await expect(page.getByText("Recall · 0/1")).toBeVisible();
  await page.getByRole("spinbutton", { name: /False negatives/ }).fill("0");
  await expect(page.getByText("Recall · Undefined")).toBeVisible();

  await select("lab-exercise-v1");
  await expect(page.getByText("Identify the cell", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Reveal next step" }).click();
  await expect(page.getByText("Locate the missed", { exact: false })).toBeVisible();

  await select("lab-example-v1");
  await expect(page.getByText("Start with six detected positives", { exact: false })).toBeVisible();
  await expect(page.getByText("Divide six by ten", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Reveal next step" }).click();
  await page.getByRole("button", { name: "Reveal next step" }).click();
  await expect(page.getByText("Divide six by ten", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Complete activity" }).click();
  await expect(page.getByText("Activity completed")).toBeVisible();
  await picture("worked-example.png");
  await select("lab-checkpoint");
  await page.getByRole("button", { name: "Assisted attempt", exact: true }).click();
  await expect(page.getByText("Mock outcome · Assisted attempt")).toBeVisible();
  await picture("mock-checkpoint.png");

  await page.getByLabel("Content scenario").selectOption("obsolete");
  await expect(revision.locator('option[value="lab-recall-v1"]')).toHaveCount(0);
  await page.getByLabel("Content scenario").selectOption("revoked");
  await expect(page.getByText("Content sources are revoked.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Activity unavailable" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Content scenario").selectOption("ready");
  await select("lab-recall-v1");
  await expect(page.getByRole("table", { name: "Confusion matrix" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await picture("mobile-recall.png");
  console.log("Activity Lab Chromium checks passed (desktop and mobile).");
} finally {
  await browser.close();
}
