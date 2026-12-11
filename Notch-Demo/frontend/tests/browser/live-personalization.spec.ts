import { expect, test } from "@playwright/test";
import type { Personalization } from "../../services/api-types";

const name = { en: "Test person", ar: "شخص الاختبار" };
const me = { id: "s", role: "student", onboarding_completed: true, name, courses: [{ course_id: "C1", access_role: "student", consent: "active" }] };

test("Settings: the learner sees every count, turns learning off, locks a key and resets what was learned", async ({ page }) => {
  let state: Personalization = {
    automatic: true, locks: [], learn_after: 3, policy_version: "ls-counts-v1", learned: { style: "analogy" },
    signals: [{ signal: "style", value: "analogy", count: 4, last_day: "2026-12-10" }, { signal: "activity", value: "lab", count: 2, last_day: "2026-12-11" }],
  };
  const writes: { method: string; path: string; body: unknown }[] = [];
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (request.method() !== "GET") writes.push({ method: request.method(), path, body: request.postDataJSON() });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/me") return json(me);
    if (path === "/me/onboarding") return json({ draft: {}, completed: true });
    if (path === "/me/personalization" && request.method() === "PUT") {
      const body = request.postDataJSON() as Partial<Personalization>;
      state = { ...state, ...body };
      state.learned = state.automatic && !state.locks.includes("style") && state.signals.length ? { style: "analogy" } : {};
      return json(state);
    }
    if (path === "/me/personalization") return json(state);
    if (path === "/me/personalization/reset") { state = { ...state, signals: [], learned: {} }; return json(state); }
    return json({ code: "not_mocked" }, 404);
  });
  await page.goto("/student/st18");
  const card = page.getByTestId("personalization-settings");
  await expect(card.getByRole("row", { name: /Explanation style: Analogy/ })).toContainText("4");
  await expect(card.getByRole("row", { name: /Activity: Opened a lab/ })).toContainText("2026-12-11");
  await expect(card.getByText("learned: Analogy")).toBeVisible();

  // Each control saves at once; it shows the new state when the server answers.
  await card.getByRole("checkbox", { name: /Explanation style/ }).click();
  await expect(card.getByRole("checkbox", { name: /Explanation style/ })).toBeChecked();
  await expect(card.getByText("learned: Analogy")).toHaveCount(0);
  await card.getByRole("switch", { name: "Learn my lesson defaults from my choices" }).click();
  await expect(card.getByRole("switch", { name: "Learn my lesson defaults from my choices" })).not.toBeChecked();
  await expect(card.getByRole("status")).toHaveText("Automatic personalization is off. Nothing is counted or used.");
  await expect(card.getByRole("checkbox", { name: /Level of detail/ })).toBeDisabled();
  await card.getByRole("button", { name: "Forget what NOTCH learned" }).click();
  await expect(card.getByText("Nothing yet.")).toBeVisible();
  expect(writes).toEqual([
    { method: "PUT", path: "/me/personalization", body: { locks: ["style"] } },
    { method: "PUT", path: "/me/personalization", body: { automatic: false } },
    { method: "POST", path: "/me/personalization/reset", body: {} },
  ]);
});

test("Settings in Arabic: the card reads right to left, its controls are named and counts stay left to right", async ({ page }) => {
  const state: Personalization = {
    automatic: true, locks: [], learn_after: 3, policy_version: "ls-counts-v1", learned: { detail: "brief" },
    signals: [{ signal: "detail", value: "brief", count: 3, last_day: "2026-12-10" }],
  };
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/me") return json(me);
    if (path === "/me/onboarding") return json({ draft: {}, completed: true });
    if (path === "/me/personalization") return json(state);
    return json({ code: "not_mocked" }, 404);
  });
  await page.goto("/student/st18");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const card = page.getByTestId("personalization-settings");
  await expect(card.getByRole("heading", { name: "التخصيص التلقائي" })).toBeVisible();
  await expect(card.getByRole("switch", { name: "تعلّم إعدادات دروسي الافتراضية من اختياراتي" })).toBeChecked();
  await expect(card.getByRole("checkbox", { name: /مستوى التفصيل/ })).toBeVisible();
  await expect(card.getByRole("group", { name: "استخدم إجابتي دائماً في" })).toBeVisible();
  const table = card.getByRole("table", { name: "ما عدّه نوتش" });
  await expect(table.getByRole("row", { name: /مستوى التفصيل: موجز/ })).toBeVisible();
  // Counts and dates sit in left-to-right isolates; the cells themselves follow the page direction.
  await expect(table.locator("td bdi[dir=ltr]")).toHaveText(["3", "2026-12-10"]);
  await expect(table.locator("td").nth(1)).not.toHaveAttribute("dir", "ltr");
  await expect(card.getByRole("button", { name: "انسَ ما تعلّمه نوتش" })).toBeEnabled();
});
