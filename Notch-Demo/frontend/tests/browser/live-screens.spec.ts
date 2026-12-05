import { expect, test, type Page } from "@playwright/test";
import type { BuildHistory, ConfidenceOverview, Job, KnowledgeBuild, LectureMaterial, Material } from "../../services/api-types";

const name = { en: "Test person", ar: "شخص الاختبار" };
const accounts = {
  student: { id: "s", role: "student", name, courses: [{ course_id: "C1", access_role: "student", consent: "active" }] },
  reviewer: { id: "i", role: "instructor", name, courses: [{ course_id: "C1", access_role: "instructor", consent: "none", can_review: true, can_publish: true }] },
  viewer: { id: "i2", role: "instructor", name, courses: [{ course_id: "C1", access_role: "instructor", consent: "none", can_review: false, can_publish: false }] },
  advisor: { id: "a", role: "advisor", name, courses: [{ course_id: "C1", access_role: "advisor", consent: "none" }] },
};
const material = { id: "m1", title: "Lecture 1", status: "ready", page_count: 2, pages: [{ id: "p1", page: 1, status: "pending" }, { id: "p2", page: 2, status: "approved" }], source: { available: false, content_type: null, reason: "not_stored" } } satisfies Material;
const catalog = { items: [{ id: "C1", code: "C1", title: { en: "Test course", ar: "مقرر الاختبار" } }], next_cursor: null };

async function mockApi(page: Page, account: keyof typeof accounts, extra: Record<string, unknown> = {}) {
  const writes: { method: string; path: string; body: unknown; csrf: string | undefined }[] = [];
  let strictness = "hints-only";
  let reviewed = false;
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() !== "GET") writes.push({ method: request.method(), path, body: request.postDataJSON(), csrf: request.headers()["x-csrftoken"] });
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/me") return json(accounts[account]);
    if (path === "/courses") return json(catalog);
    if (path === "/courses/C1/announcements") return json(extra.announcements ?? { items: [], next_cursor: null });
    if (path === "/courses/C1/path") return json(extra.path ?? {});
    if (path === "/courses/C1/materials") return json({ items: extra.materials ?? [reviewed ? { ...material, pages: material.pages.map(page => ({ ...page, status: "approved" })) } : material], next_cursor: null });
    if (path === "/courses/C1/knowledge/builds") return json(extra.history ?? { items: [], request: null });
    if (path === "/courses/C1/knowledge/confidence") return json({ threshold: 80, concepts: [], publish_error: null });
    if (path === "/courses/C1/knowledge/proposal") return json({ proposal_id: null, build_job_id: null, concepts: [], edges: [] });
    if (path === "/courses/C1/materials/m1/pages/p1/review") { reviewed = true; return json({}); }
    if (path === "/courses/C1/settings") { if (request.method() === "PUT") strictness = (request.postDataJSON() as { tutor_strictness: string }).tutor_strictness; return json({ tutor_strictness: strictness }); }
    if (path === "/advisor/caseload") return json({ students: [{ student_id: "x", name: { en: "Assigned Student", ar: "طالب مسند" }, risk: "at_risk", reason_code: "inactive", last_active: "2026-11-20T10:00:00Z" }] });
    throw new Error(`Uncontracted request: ${request.method()} ${path}`);
  });
  return writes;
}
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k !== "notch-appearance"));

test("student path lists objectives with mastery and links the recommended objective to practice", async ({ page }) => {
  await mockApi(page, "student", { announcements: { items: [{ id: "n2", title: { en: "Exam moved", ar: "تم تغيير موعد الاختبار" }, body: { en: "Now on Sunday.", ar: "أصبح يوم الأحد." }, created_at: "2026-11-29T10:00:00Z" }, { id: "n1", title: { en: "Welcome", ar: "أهلاً" }, body: { en: "Start here.", ar: "ابدأ هنا." }, created_at: "2026-11-01T10:00:00Z" }], next_cursor: null }, path: { next: { next_objective_id: "o2", reason_code: "continue" }, objectives: [
    { objective: { id: "o1", title: { en: "Variables", ar: "المتغيرات" } }, mastery: 0.8, unlocked: true },
    { objective: { id: "o2", title: { en: "Loops", ar: "الحلقات" } }, unlocked: false },
  ] } });
  await page.goto("/student/courses/C1/path");
  await expect(page.getByText("Variables", { exact: true })).toBeVisible();
  await expect(page.getByText("Mastery: 80%")).toBeVisible();
  await expect(page.getByText(/Not assessed yet/)).toBeVisible();
  await expect(page.getByText(/Locked until prerequisites/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with the recommended objective" })).toHaveAttribute("href", "/student/courses/C1/practice?objective=o2");
  await expect(page.getByRole("heading", { name: "Announcements" })).toBeVisible();
  await expect(page.getByText("Exam moved", { exact: true })).toBeVisible();
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(page.getByText("تم تغيير موعد الاختبار", { exact: true })).toBeVisible();
  await expect(page.getByText("الحلقات", { exact: true })).toBeVisible();
  expect(await storedKeys(page)).toEqual([]);
});

test("instructor reviewer decides a pending page from the queue with CSRF; the queue refreshes", async ({ page }) => {
  const writes = await mockApi(page, "reviewer");
  await page.goto("/instructor/approvals");
  await page.getByRole("button", { name: "Review Lecture 1 · page 1", exact: true }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("No evidence page is waiting for review in this course.")).toBeVisible();
  expect(writes).toEqual([{ method: "POST", path: "/courses/C1/materials/m1/pages/p1/review", body: { status: "approved" }, csrf: "token" }]);
  expect(await storedKeys(page)).toEqual([]);
});

test("instructor without review rights sees materials but no decision buttons", async ({ page }) => {
  const writes = await mockApi(page, "viewer");
  await page.goto("/instructor/semester");
  await page.getByText("Pages", { exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: /^Page 1\s*Pending$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose files" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await page.goto("/instructor/settings");
  await expect(page.getByText("Only course publishers can change this.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save tutor style", exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Semester Preparation uploads both file types, reports duplicates and reuse, and manages files from the course tab", async ({ page }) => {
  let original: Material = { id: "m1", title: "Lecture 1", role: "instructor", status: "published", current_version: true,
    lecture_number: 1, page_count: 1, pages: [{ id: "p1", page: 1, status: "approved" }] };
  const materials: Material[] = [];
  const uploads: { name: string; title: FormDataEntryValue | null; kind: FormDataEntryValue | null; revision: FormDataEntryValue | null }[] = [];
  const buildRequests: unknown[] = [];
  let buildRequest: Job | null = null;
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ json: body, status });
    if (path === "/api/v1/me") return json(accounts.reviewer);
    if (path === "/api/v1/courses") return json(catalog);
    if (path === "/api/v1/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/api/v1/courses/C1/materials" && request.method() === "GET")
      return json({ items: [original, ...materials], next_cursor: null });
    if (path === "/api/v1/courses/C1/materials") {
      expect(request.method()).toBe("POST");
      expect(request.headers()["x-csrftoken"]).toBe("token");
      const form = await new Response(new Uint8Array(request.postDataBuffer()!), { headers: { "Content-Type": request.headers()["content-type"] } }).formData();
      const name = (form.get("file") as File).name;
      uploads.push({ name, title: form.get("title"), kind: form.get("kind"), revision: form.get("revision_of") });
      const base: Material = {
        id: name, upload_id: name, file_name: name, title: String(form.get("title")),
        role: form.get("kind") === "umbrella" ? "umbrella" : "instructor", current_version: false, status: "processing",
      };
      if (name === "Copy of lecture.pdf") materials.push({ ...original, upload_id: name, file_name: name, duplicate_of: original.id });
      else if (name === "Long deck.pdf") materials.push({ ...base, status: "failed", error_code: "too_many_pages" });
      else if (name === "Reference.md") materials.push({ ...base, status: "published", current_version: true });
      else materials.push({ ...base, status: "published", current_version: true, lecture_number: original.lecture_number });
      return json(base, 201);
    }
    if (path === "/api/v1/courses/C1/materials/m1") {
      expect(request.method()).toBe("PATCH");
      expect(request.postDataJSON()).toEqual({ lecture_number: 3 });
      original = { ...original, lecture_number: 3 };
      return json(original);
    }
    if (path === "/api/v1/courses/C1/knowledge/proposal") return json({ proposal_id: null, build_job_id: null, concepts: [], edges: [] });
    if (path === "/api/v1/courses/C1/knowledge/confidence") return json({ threshold: 80, concepts: [], publish_error: null });
    if (path === "/api/v1/courses/C1/knowledge/builds") {
      if (request.method() === "POST") {
        buildRequests.push(request.postDataJSON());
        buildRequest = { id: "request", kind: "build_request", status: "completed", result: { reused: true, build_job_id: "build" } };
        return json(buildRequest, 202);
      }
      return json({ request: buildRequest, items: [{ id: "build", status: "completed", documents: [], concepts_found: 0, links_found: 0, no_links_reason: "no_concepts" }] });
    }
    throw new Error(`Uncontracted request: ${request.method()} ${path}`);
  });

  const file = (name: string, mimeType = "application/pdf") => ({ name, mimeType, buffer: Buffer.from("intercepted fixture") });
  await page.goto("/instructor/semester");
  await expect(page.getByText(/no published reference/)).toBeVisible();
  await page.getByLabel("Drop lecture files here").setInputFiles([file("Copy of lecture.pdf"), file("Long deck.pdf")]);
  const duplicate = page.getByRole("status").filter({ hasText: "already added" });
  await expect(duplicate).toContainText("Copy of lecture.pdf");
  await expect(duplicate.getByRole("link", { name: "Lecture 1" })).toHaveAttribute("href", "#material-m1");
  await expect(page.getByTestId("lecture-row").filter({ hasText: "Long deck" })).toContainText("more pages than the server allows");

  const dropped = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["intercepted fixture"], "Reference.md", { type: "text/markdown" }));
    return transfer;
  });
  await page.getByText("Drop reference files here", { exact: true }).locator("..").dispatchEvent("drop", { dataTransfer: dropped });
  await dropped.dispose();
  await expect(page.getByTestId("umbrella-row")).toContainText("Published");
  await expect(page.getByText(/no published reference/)).toHaveCount(0);
  await page.getByRole("button", { name: "Start Concept Extraction" }).click();
  await expect(page.getByText("Nothing changed since the last extraction.")).toBeVisible();
  expect(buildRequests).toEqual([{ document_ids: ["m1", "Reference.md"], locale: "en" }]);

  await page.goto("/instructor/courses/C1/semester");
  await expect(page.getByRole("navigation", { name: "Course navigation" }).getByRole("link", { name: "Semester Preparation" })).toHaveAttribute("aria-current", "page");
  const lecture = page.getByTestId("lecture-row").filter({ hasText: "Lecture 1" });
  await lecture.getByLabel("Lecture number").fill("3");
  await lecture.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/is lecture 3/)).toBeVisible();
  await lecture.locator('input[type="file"]').setInputFiles(file("New slides.pdf"));
  await expect(page.getByTestId("lecture-row").filter({ hasText: "New slides" })).toContainText("Published");
  expect(uploads).toEqual(expect.arrayContaining([
    { name: "Copy of lecture.pdf", title: "Copy of lecture", kind: "lecture", revision: null },
    { name: "Long deck.pdf", title: "Long deck", kind: "lecture", revision: null },
    { name: "Reference.md", title: "Reference", kind: "umbrella", revision: null },
    { name: "New slides.pdf", title: "New slides", kind: "lecture", revision: "m1" },
  ]));
  expect(uploads).toHaveLength(4);
});

test("Semester Preparation restores queued and active extraction and material progress after reload", async ({ page }) => {
  const history: BuildHistory = { items: [], request: { id: "request", kind: "build_request", status: "queued", created_at: "2026-11-28T12:00:00Z" } };
  const uploading: Material = { id: "upload", title: "Lecture processing", status: "processing", role: "instructor", current_version: false };
  const writes = await mockApi(page, "reviewer", { history, materials: [material, uploading] });
  const url = "/instructor/courses/C1/semester";
  await page.goto(url);
  await expect(page.getByText(/Waiting for the engine to prepare/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Waiting for the engine to prepare/)).toBeVisible();
  await expect(page.getByTestId("lecture-row").filter({ hasText: "Lecture processing" })).toContainText("The server is reading this file.");

  history.request = { ...history.request!, status: "completed", result: { build_job_id: "build", reused: false } };
  const build: KnowledgeBuild = { id: "build", status: "processing", created_at: "2026-11-28T12:01:00Z", concepts_found: 0, links_found: 0,
    no_links_reason: null, documents: [
      { version_id: "r", title: "Reference", status: "completed", role: "umbrella", completedSteps: 1 },
      { version_id: "m1", title: "Lecture 1", status: "processing", role: "instructor", completedSteps: 2 },
    ] };
  history.items.push(build);
  await expect(page.getByText("1 of 2 documents processed")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("progressbar", { name: "Extraction progress" })).toHaveAttribute("aria-valuenow", "50");
  await page.reload();
  await expect(page.getByText("2 steps completed")).toBeVisible();
  await expect(page.getByText("1 of 2 documents processed")).toBeVisible();

  Object.assign(build, { status: "completed", concepts_found: 4, no_links_reason: "no_matching_reference" });
  Object.assign(build.documents[1], { status: "completed", completedSteps: 5 });
  await expect(page.getByText("2 of 2 documents processed")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("4 concepts · 0 links found")).toBeVisible();
  await expect(page.getByText("No reference passage matched the lecture concepts.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("5 steps completed")).toBeVisible();
  expect(writes).toEqual([]);
});

function lecturePdf() {
  const contents = ["Introduction", "Variables and data types", "Examples"].map(title => `BT /F1 24 Tf 32 310 Td (${title}) Tj ET`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...contents.flatMap((content, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 630 354] /Resources << /Font << /F1 3 0 R >> >> /Contents ${index * 2 + 5} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const start = pdf.length;
  return Buffer.from(pdf + `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

test("a lecture card opens the PDF reader with source page links and bilingual concept details", async ({ page }) => {
  const lecture: LectureMaterial = {
    material: { ...material, id: "version:lecture", role: "instructor", status: "published", file_name: "lecture-data-types.pdf",
      title: "Variables and data types", page_count: 3, lecture_number: 1,
      source: { available: true, content_type: "application/pdf", reason: null } },
    concepts: [{ id: "var", label: { en: "Variable", ar: "المتغير" }, summary: { en: "A named value.", ar: "قيمة مسماة." }, pages: [2], status: "published",
      confidence: 95, scoring_error: null }],
    extraction_complete: true,
  };
  await mockApi(page, "reviewer", { materials: [lecture.material] });
  const materialUrl = "/api/v1/courses/C1/materials/version%3Alecture";
  await page.route(`**${materialUrl}`, route => route.fulfill({ json: lecture }));
  await page.route(`**${materialUrl}/source`, route => route.fulfill({ contentType: "application/pdf", body: lecturePdf() }));
  await page.setViewportSize({ width: 1540, height: 1000 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/instructor/courses/C1/semester");
  const card = page.getByRole("link", { name: /Variables and data types/ });
  await expect(card).toHaveAttribute("href", "/instructor/semester/lectures/version%3Alecture?course=C1");
  await card.click();
  const heading = page.getByRole("heading", { name: "Variables and data types", level: 1 });
  await expect(heading).toBeVisible();
  await expect(heading.locator("..").getByText("lecture-data-types.pdf")).toBeVisible();
  const pdf = page.getByRole("img", { name: /Original lecture PDF, page / });
  await expect(pdf).toBeVisible();
  await expect(pdf).toHaveAccessibleName("Original lecture PDF, page 1");
  expect(await pdf.evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")?.getImageData(0, 0, 1, 1).data[3])).toBe(255);
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Variable", exact: true })).toBeVisible();
  await expect(page.getByText("المتغير", { exact: true })).toBeVisible();
  await expect(page.getByText(/AI confidence 95%/)).toBeVisible();
  const extract = page.getByRole("heading", { name: "Extracted concepts" });
  expect((await pdf.boundingBox())!.x).toBeLessThan((await extract.boundingBox())!.x);
  await page.screenshot({ path: test.info().outputPath("lecture-layout.png") });

  const marked = page.getByRole("button", { name: "Go to page 2, has concepts" });
  await expect(marked.locator("span")).toBeVisible();
  await page.getByRole("link", { name: "Page 2", exact: true }).click();
  await expect(marked).toHaveAttribute("aria-current", "page");
  await expect(pdf).toHaveAccessibleName("Original lecture PDF, page 2");
  const normalWidth = (await pdf.boundingBox())!.width;
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByText("125%", { exact: true })).toBeVisible();
  await expect.poll(async () => (await pdf.boundingBox())?.width ?? 0).toBeGreaterThan(normalWidth);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Page 3 of 3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous page" }).click();
  await expect(page.getByText("Page 2 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Details" }).click();
  const details = page.getByRole("dialog", { name: "Variable" });
  await expect(details.getByText("A named value.")).toBeVisible();
  await expect(details.getByText("قيمة مسماة.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Page 2 of 3")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await pdf.boundingBox())!.y).toBeLessThan((await extract.boundingBox())!.y);
});

test("instructor publisher saves tutor strictness through the settings endpoint", async ({ page }) => {
  const writes = await mockApi(page, "reviewer");
  await page.goto("/instructor/settings");
  await page.getByLabel("Answers allowed").check();
  await page.getByRole("button", { name: "Save tutor style", exact: true }).click();
  await expect(page.getByText("Tutor style saved.")).toBeVisible();
  expect(writes).toEqual([{ method: "PUT", path: "/courses/C1/settings", body: { tutor_strictness: "answer-allowed" }, csrf: "token" }]);
});

test("Semester Preparation saves the threshold and offers review only when the concept state allows it", async ({ page }) => {
  await mockApi(page, "reviewer");
  const overview: ConfidenceOverview = { threshold: 80, publish_error: null, concepts: [
    { id: "A", proposal_id: "extract-1", label: { en: "Waiting concept", ar: "مفهوم بانتظار القرار" },
      status: "needs_approval", confidence: 72, scoring_error: null },
    { id: "B", proposal_id: "extract-1", label: { en: "Unscored concept", ar: "مفهوم بلا درجة" },
      status: "needs_approval", confidence: null, scoring_error: "provider_busy" },
  ] };
  const writes: unknown[] = [];
  await page.route("**/knowledge/confidence**", route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: overview });
    expect(req.headers()["x-csrftoken"]).toBe("token");
    const body = req.postDataJSON();
    writes.push(body);
    if (req.method() === "PATCH") {
      overview.threshold = body.threshold;
      return route.fulfill({ json: { threshold: overview.threshold, publish_error: null } });
    }
    const concept = overview.concepts.find(c => c.id === body.concept_id)!;
    concept.status = body.decision === "approve" ? "published" : "rejected";
    return route.fulfill({ json: concept });
  });
  await page.goto("/instructor/courses/C1/semester");
  const slider = page.getByRole("slider", { name: "Auto-approval threshold" });
  await expect(slider).toBeEnabled();
  await expect(slider).toHaveValue("80");
  await slider.press("End");
  await slider.press("ArrowLeft");
  await page.getByRole("button", { name: "Save threshold" }).click();
  await expect(page.getByText("Threshold saved.")).toBeVisible();
  await page.reload();
  await expect(slider).toHaveValue("99");

  await page.getByRole("tab", { name: "Concept Management" }).click();
  const waiting = page.getByRole("listitem").filter({ hasText: "Waiting concept" });
  const failed = page.getByRole("listitem").filter({ hasText: "Unscored concept" });
  await expect(waiting.getByText(/AI confidence 72%/)).toBeVisible();
  await expect(failed.getByText("The AI model was busy during scoring.")).toBeVisible();
  await expect(failed.getByRole("button", { name: "Approve" })).toBeDisabled();
  await waiting.getByRole("button", { name: "Approve" }).click();
  await expect(waiting).toHaveCount(0);
  await failed.getByRole("button", { name: "Reject" }).click();
  await expect(failed).toHaveCount(0);
  expect(writes).toEqual([{ threshold: 99 }, { concept_id: "A", decision: "approve" }, { concept_id: "B", decision: "reject" }]);
});

test("advisor sees the assigned caseload and no instructor navigation", async ({ page }) => {
  await mockApi(page, "advisor");
  await page.goto("/advisor/ad2");
  await expect(page.getByText("Assigned Student", { exact: true })).toBeVisible();
  await expect(page.getByText(/At risk · inactive/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Materials", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
});
