import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

type Persona = "student" | "staff" | "advisor";
export async function signIn(page: Page, persona: Persona) {
  const credentials = JSON.parse(readFileSync(path.resolve("test-results/credentials-t09a.json"), "utf8"))[persona];
  await page.goto("/login");
  await page.getByLabel("University email").fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  const response = await page.request.get("/api/v1/me");
  expect(response.status()).toBe(200);
  return response.json();
}

export async function csrfHeaders(page: Page) {
  const cookies = await page.context().cookies();
  const token = cookies.find(cookie => cookie.name === "csrftoken")?.value;
  expect(!!token).toBe(true);
  return { "X-CSRFToken": decodeURIComponent(token!), Origin: "http://127.0.0.1:3019" };
}
