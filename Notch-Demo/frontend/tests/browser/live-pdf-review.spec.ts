import { expect, test, type Page } from "@playwright/test";
import type { MaterialPage, MaterialSource } from "../../services/api-types";

// Component tests use a contract API mock. The real PDF viewer is checked in the isolated demo.
const available: MaterialSource = { available: true, content_type: "application/pdf", reason: null };
const sourceUrl = "/api/v1/courses/C1/materials/m1/source";
const reviewUrl = "/api/v1/courses/C1/materials/m1/pages/p2/review";
const course = { id: "C1", code: "C1", title: { en: "Machine Learning", ar: "تعلّم الآلة" } };

async function mockReview(page: Page, options: {
  source?: MaterialSource;
  canReview?: boolean;
  inline?: boolean;
  probe?: { status: number };
} = {}) {
  const { source = available, canReview = true, inline = true, probe } = options;
  const pages: MaterialPage[] = [1, 2, 3].map(page => ({ id: `p${page}`, page, status: "pending" }));
  const writes: { path: string; body: unknown; csrf?: string }[] = [];
  await page.addInitScript(value => Object.defineProperty(navigator, "pdfViewerEnabled", { value }), inline);
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    switch (path) {
      case "/api/v1/me":
        return route.fulfill({ json: {
          id: "instructor", role: "instructor", name: { en: "Instructor", ar: "مدرّس" },
          courses: [{ course_id: course.id, access_role: "instructor", can_review: canReview, can_publish: false }],
        } });
      case "/api/v1/courses":
        return route.fulfill({ json: { items: [course], next_cursor: null } });
      case "/api/v1/courses/C1/materials":
        return route.fulfill({ json: { items: [{
          id: "m1", title: "Lecture 1", page_count: 3, status: "pending",
          pages, source: canReview ? source : undefined,
        }], next_cursor: null } });
      case "/api/v1/auth/csrf":
        return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=fixture; Path=/; SameSite=Lax" } });
      case sourceUrl:
        if (request.method() === "HEAD") {
          return route.fulfill({ status: probe?.status ?? 200, contentType: "application/pdf" });
        }
        return route.fulfill({ contentType: "text/html", body: "<p>PDF frame fixture</p>" });
      case reviewUrl: {
        const body = request.postDataJSON() as { status: "approved" | "rejected" };
        writes.push({ path, body, csrf: request.headers()["x-csrftoken"] });
        pages[1] = { ...pages[1], status: body.status };
        return route.fulfill({ json: {} });
      }
      default:
        return route.fulfill({ status: 404, json: { error: { code: "not_found" } } });
    }
  });
  return writes;
}

function pane(page: Page) {
  return page.getByRole("region", { name: "Page review", exact: true });
}

test("pending row, arrows, number entry and approval select the correct source page", async ({ page }) => {
  const writes = await mockReview(page);
  let viewerLoads = 0;
  page.on("request", request => {
    if (request.method() === "GET" && new URL(request.url()).pathname === sourceUrl) viewerLoads += 1;
  });
  await page.goto("/instructor/approvals");
  const rowTwo = page.getByRole("button", { name: "Review Lecture 1 · page 2", exact: true });
  await rowTwo.click();
  const review = pane(page);
  const frame = review.locator("iframe");
  await expect(frame).toHaveAttribute("src", `${sourceUrl}#page=2`);
  await expect(rowTwo).toHaveAttribute("aria-current", "true");
  await expect.poll(() => viewerLoads).toBe(1);

  await page.keyboard.press("ArrowLeft");
  await expect(frame).toHaveAttribute("src", `${sourceUrl}#page=1`);
  await expect(review.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect.poll(() => viewerLoads).toBe(2);

  const input = review.getByRole("textbox", { name: "Page number" });
  await input.fill("99");
  await input.press("Enter");
  await expect(frame).toHaveAttribute("src", `${sourceUrl}#page=3`);
  await expect(review.getByRole("button", { name: "Next page" })).toBeDisabled();

  await review.getByRole("button", { name: "Previous page" }).click();
  await expect(rowTwo).toHaveAttribute("aria-current", "true");
  await review.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(frame).toHaveAttribute("src", `${sourceUrl}#page=3`);
  await expect(rowTwo).toHaveCount(0);
  expect(writes).toEqual([{ path: reviewUrl, body: { status: "approved" }, csrf: "fixture" }]);
});

const unavailable = [
  ["not_stored", "This material was added before original files were kept."],
  ["removed", "The original file is no longer stored."],
  ["not_pdf", "Preview is available for PDF files only."],
] as const;
for (const [reason, message] of unavailable) {
  test(`Semester Preparation explains ${reason} and keeps decisions available`, async ({ page }) => {
    const writes = await mockReview(page, { source: { available: false, content_type: null, reason } });
    await page.goto("/instructor/semester");
    await page.getByText("Review pages", { exact: true }).click();
    await page.getByRole("button", { name: "Review page 2", exact: true }).click();
    const review = pane(page);
    await expect(review.getByText(message)).toBeVisible();
    await expect(review.locator("iframe")).toHaveCount(0);
    await review.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(review.getByRole("textbox", { name: "Page number" })).toHaveValue("3");
    expect(writes).toEqual([{ path: reviewUrl, body: { status: "rejected" }, csrf: "fixture" }]);
  });
}

test("users without course review permission cannot open a pane on either entry point", async ({ page }) => {
  await mockReview(page, { canReview: false });
  await page.goto("/instructor/approvals");
  await expect(page.getByText("Lecture 1 · page 2")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Review Lecture/ })).toHaveCount(0);
  await page.goto("/instructor/semester");
  await page.getByText("Pages", { exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: /^Page 2\s*Pending$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Review page/ })).toHaveCount(0);
  await expect(pane(page)).toHaveCount(0);
});

test("failed PDF checks can retry and unsupported viewers have a page-specific link", async ({ page }) => {
  const probe = { status: 500 };
  await mockReview(page, { probe, inline: false });
  await page.goto("/instructor/approvals");
  await page.getByRole("button", { name: "Review Lecture 1 · page 2", exact: true }).click();
  const review = pane(page);
  await expect(review.getByRole("alert")).toContainText("The PDF could not be opened.");
  probe.status = 200;
  await review.getByRole("button", { name: "Retry" }).click();
  await expect(review.getByRole("link", { name: "Open in new tab" })).toHaveAttribute("href", `${sourceUrl}#page=2`);
  await expect(review.locator("iframe")).toHaveCount(0);
});

test("offline mode preserves the selected page and disables decisions", async ({ page, context }) => {
  await mockReview(page, { inline: false });
  await page.goto("/instructor/approvals");
  await page.getByRole("button", { name: "Review Lecture 1 · page 2", exact: true }).click();
  const review = pane(page);
  await expect(review.getByRole("link", { name: "Open in new tab" })).toBeVisible();
  await context.setOffline(true);
  await expect(review.getByText(/^You are offline/)).toBeVisible();
  await expect(review.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await expect(review.getByRole("textbox", { name: "Page number" })).toHaveValue("2");
  await context.setOffline(false);
  await expect(review.getByRole("button", { name: "Approve", exact: true })).toBeEnabled();
});
