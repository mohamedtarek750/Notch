import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import type { BankItem, BankOptions, BankRun, BankStats, SavedExamStyle } from "../../services/api-types";

const name = { en: "Test instructor", ar: "مدرس تجريبي" };
const course = { id: "ST1", code: "ST1", title: { en: "Probability and Statistics", ar: "الاحتمالات والإحصاء" } };
const root = "/courses/ST1/question-bank";
const options: BankOptions = {
  lectures: [{ id: "l1", number: 1, title: "Probability" }, { id: "l2", number: 2, title: "Distributions" }],
  concepts: [
    { id: "c:events", label: { en: "Events", ar: "الأحداث" }, available: true, locations: [{ lecture_id: "l1", page: 1 }] },
    { id: "c:conditional", label: { en: "Conditional probability", ar: "الاحتمال الشرطي" }, available: true, locations: [{ lecture_id: "l1", page: 4 }] },
    { id: "c:random", label: { en: "Random variables", ar: "المتغيرات العشوائية" }, available: true, locations: [{ lecture_id: "l2", page: 2 }] },
    { id: "c:expected", label: { en: "Expected value", ar: "القيمة المتوقعة" }, available: true, locations: [{ lecture_id: "l2", page: 5 }] },
    { id: "c:joint", label: { en: "Joint distributions", ar: "التوزيعات المشتركة" }, available: false, locations: [] },
  ],
};

const comparisonDir = process.env.QBANK_COMPARISON_DIR;
const blankStats: BankStats = { total: 0, approved: 0, pending: 0, covered: 0, by_type: {}, by_difficulty: {}, by_concept: {} };
async function capture(page: Page, name: string) {
  if (comparisonDir) await page.screenshot({ path: join(comparisonDir, name), animations: "disabled" });
}

test("confirms a run of over three concepts and restores quota progress after reload", async ({ page, browser }) => {
  let run: BankRun | null = null;
  const writes: { method: string; body: Record<string, unknown> }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=test; Path=/" } });
    if (path === "/me") return json({ id: "i", role: "instructor", name, courses: [{ course_id: course.id, access_role: "instructor", consent: "none", can_review: true, can_publish: true }] });
    if (path === "/courses") return json({ items: [course], next_cursor: null });
    if (path === root) return json({
      settings: { kinds: { choice: 3, critique: 1, open: 0, transfer: 0 }, difficulty: { easy: 1, medium: 2, hard: 1 }, per_concept: 3 },
      coverage: { objectives_total: 5, objectives_measurable: run ? 1 : 0, items_approved: run ? 3 : 0, drafts_pending: 0 },
      banks: { practice: { ...blankStats, total: run ? 3 : 0, approved: run ? 3 : 0, covered: run ? 1 : 0 }, exam: blankStats },
      catalog: options, exam_style: { style_notes: "", exemplars: [] },
    });
    if (path === `${root}/options`) return json(options);
    if (path === `${root}/run`) {
      if (request.method() === "GET") return json(run);
      const body = request.postDataJSON();
      writes.push({ method: request.method(), body });
      if (request.method() === "POST") {
        run = {
          id: body.id, running: false, paused: 2,
          concepts: options.concepts.slice(0, 4).map((c, i) => ({
            objective_id: c.id, label: c.label, status: i === 0 ? "completed" : i === 1 ? "failed" : "paused",
            reasons: i === 1 ? ["provider_quota"] : [], published: i === 0 ? 3 : 0, planned: 3,
          })),
        };
      }
      return json(run, 202);
    }
    return json({ items: [], next_cursor: null });
  });
  await page.goto("/instructor/question-bank");
  await expect(page.getByRole("button", { name: "Generate Questions" })).toBeEnabled();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("light");
  await capture(page, "stage-1-dashboard.png");
  await page.getByRole("button", { name: "Generate Questions" }).click();
  const dialog = page.getByRole("dialog", { name: "Generate questions" });
  const next = dialog.getByRole("button", { name: "Next" });
  await next.click();
  await expect(next).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: /Joint distributions/ })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Search concepts" }).fill("events");
  await expect(dialog.getByRole("checkbox", { name: /Events/ })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: /Expected value/ })).toHaveCount(0);
  await dialog.getByRole("tab", { name: "Entire lectures" }).click();
  await dialog.getByRole("textbox", { name: "Search lectures" }).fill("Distributions");
  await dialog.getByRole("button", { name: "Select shown" }).click();
  await expect(dialog.getByText(/2 concepts selected/)).toBeVisible();
  await dialog.getByRole("tab", { name: "All approved concepts" }).click();
  await expect(dialog.getByText(/4 concepts selected/)).toBeVisible();
  await capture(page, "stage-1-selection.png");
  await next.click();
  await dialog.getByLabel("Critique a worked solution").fill("2");
  await next.click();
  await expect(dialog.getByText("4 planned AI calls")).toBeVisible();
  expect(writes).toHaveLength(0);
  await capture(page, "stage-1-confirmation.png");
  await dialog.getByRole("button", { name: "Confirm and generate" }).click();
  await expect(dialog.getByText("2 of 4 concepts processed")).toBeVisible();
  expect(writes[0].body).toMatchObject({ confirmed_calls: 4, kinds: { choice: 3, critique: 2, transfer: 0 }, objective_ids: options.concepts.slice(0, 4).map((c) => c.id) });
  await page.reload();
  await page.getByRole("button", { name: "View generation progress" }).click();
  await expect(dialog.getByText("The model provider quota was reached.")).toBeVisible();
  await capture(page, "stage-1-progress.png");
  await dialog.getByRole("button", { name: "Retry failed concepts" }).click();
  await expect(dialog.getByText(/^1 planned AI call\./)).toBeVisible();
  expect(writes).toHaveLength(1);
  await dialog.getByRole("button", { name: "Confirm generation" }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ method: "PATCH", body: { action: "retry", confirmed_calls: 1 } });

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("dark");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await page.getByRole("button", { name: "عرض تقدم التوليد" }).click();
  const arabic = page.getByRole("dialog", { name: "توليد الأسئلة" });
  await expect(arabic).toHaveAttribute("dir", "rtl");
  await expect(arabic.getByText("تم بلوغ حصة مزود النموذج.")).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme");
  await capture(page, "stage-1-progress-ar-dark.png");

  if (comparisonDir) {
    const demo = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await demo.goto("https://notch-demo.vercel.app/instructor/question-bank", { waitUntil: "domcontentloaded" });
    await demo.getByRole("combobox", { name: "Appearance" }).selectOption("light");
    await capture(demo, "demo-dashboard.png");
    await demo.getByRole("button", { name: "Generate Questions" }).click();
    const demoDialog = demo.getByRole("dialog", { name: "Generate questions" });
    const demoNext = demoDialog.getByRole("button", { name: "Next" });
    await demoNext.click();
    await demoDialog.getByRole("tab", { name: "All approved concepts" }).click();
    await capture(demo, "demo-selection.png");
    await demoNext.click();
    await demoNext.click();
    await capture(demo, "demo-confirmation.png");
    await demoDialog.getByRole("button", { name: "Generate (simulated)" }).click();
    await expect(demoDialog.getByText(/candidate questions created/)).toBeVisible();
    await capture(demo, "demo-progress.png");
    await demo.close();
  }
});

test("shows published questions and sources by bank, and saves the exam style used by generation", async ({ page, browser }) => {
  let style: SavedExamStyle = { style_notes: "", exemplars: [] };
  let run: BankRun | null = null;
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const contents = { en: "Identify the incorrect step in the worked solution.", ar: "حدد الخطوة الخاطئة في الحل المعروض." };
  const practiceItem: BankItem = {
    id: "practice-1", bank: "practice", kind: "critique", concept_id: "c:events", difficulty: "hard",
    stem: contents, options: [{ id: "s1", label: { en: "Step one", ar: "الخطوة الأولى" } }, { id: "s2", label: { en: "Step two", ar: "الخطوة الثانية" } }], key: "s2",
    feedback: { en: "The sum exceeds one.", ar: "المجموع يتجاوز الواحد." }, steps: [contents, contents], hints: [],
    sources: [{ id: "source-1", version_id: "l1", title: "Probability", page: 4, section: null, excerpt: "Probabilities range from zero to one.", language: "en", pdf_available: true }],
    created_at: "2026-12-02T08:00:00Z",
  };
  const examItem: BankItem = {
    ...practiceItem, id: "exam-1", bank: "exam", kind: "transfer", concept_id: "c:random", difficulty: "medium",
    stem: { en: "A spinner has five equal sectors. Two are blue. What is the probability of landing on blue?", ar: "لقرص دوّار خمسة قطاعات متساوية، اثنان منها أزرقان. ما احتمال الوقوف على الأزرق؟" },
    options: [{ id: "a", label: { en: "2/5", ar: "٢/٥" } }, { id: "b", label: { en: "3/5", ar: "٣/٥" } }], key: "a",
    feedback: { en: "Two of the five equally likely outcomes are blue.", ar: "اثنتان من النتائج الخمس المتساوية الاحتمال زرقاوان." },
    steps: [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=test; Path=/" } });
    if (path === "/me") return json({ id: "i", role: "instructor", name, courses: [{ course_id: course.id, access_role: "instructor", consent: "none", can_review: true, can_publish: true }] });
    if (path === "/courses") return json({ items: [course], next_cursor: null });
    if (path === root) return json({
      settings: { kinds: { choice: 3, critique: 1, open: 0, transfer: 0 }, difficulty: { easy: 1, medium: 2, hard: 1 }, per_concept: 3 },
      coverage: { objectives_total: 5, objectives_measurable: 2, items_approved: 2, drafts_pending: 0 },
      banks: {
        practice: { ...blankStats, total: 1, approved: 1, covered: 1, by_type: { critique: 1 }, by_difficulty: { hard: 1 }, by_concept: { "c:events": 1 } },
        exam: { ...blankStats, total: 1, approved: 1, covered: 1, by_type: { transfer: 1 }, by_difficulty: { medium: 1 }, by_concept: { "c:random": 1 } },
      },
      catalog: options, exam_style: style,
    });
    if (path === `${root}/items`) return new URL(request.url()).searchParams.has("cursor") ? json({ items: [examItem], next_cursor: null }) : json({ items: [practiceItem], next_cursor: "page-2" });
    if (path === `${root}/options`) return json(options);
    if (path === `${root}/run` && request.method() === "GET") return json(run);
    if (path === `${root}/exam-style` || path === `${root}/run`) {
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (path.endsWith("/exam-style")) {
        style = body;
        return json(style);
      }
      run = { id: body.id, bank: body.bank, running: false, paused: 0, concepts: [] };
      return json(run, 202);
    }
    return json({ items: [], next_cursor: null });
  });
  await page.goto("/instructor/question-bank");
  await expect(page.getByText(contents.en)).toBeVisible();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("light");
  await expect(page.getByText(examItem.stem.en)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "All types" }).getByRole("option")).toHaveCount(4);
  await capture(page, "stage-2-dashboard.png");
  await page.getByRole("textbox", { name: "Search questions" }).fill("missing");
  await expect(page.getByText("No questions match these filters")).toBeVisible();
  await page.getByRole("textbox", { name: "Search questions" }).fill("worked");
  await page.getByRole("combobox", { name: "All types" }).selectOption("critique");
  await page.getByRole("button", { name: "View practice-1" }).click();
  const details = page.getByRole("dialog", { name: "Question details" });
  await expect(details.getByText("The sum exceeds one.")).toBeVisible();
  await details.getByRole("button", { name: "Probability · Page 4" }).click();
  const source = page.getByRole("dialog", { name: "Source evidence" });
  await expect(source.getByText("Probabilities range from zero to one.")).toBeVisible();
  await expect(source.getByRole("link", { name: "Open original PDF" })).toHaveAttribute("href", /ST1\/materials\/l1\/source#page=4$/);
  await capture(page, "stage-2-source.png");
  await source.getByRole("button", { name: "Close" }).click();
  await details.getByRole("button", { name: "Close" }).click();
  await page.getByRole("tab", { name: "Concepts", exact: true }).click();
  await expect(page.getByRole("row", { name: /Joint distributions/ }).getByText("No approved").first()).toBeVisible();
  await page.getByRole("tab", { name: /^Exam Preparation Question Bank/ }).click();
  await expect(page.getByText(examItem.stem.en)).toBeVisible();
  await expect(page.getByRole("cell", { name: contents.en })).toHaveCount(0);
  await page.getByRole("button", { name: "Preview Exam Simulation" }).click();
  const simulation = page.getByRole("dialog", { name: "Exam simulation preview" });
  await expect(simulation.getByText("Simulated · preview only")).toBeVisible();
  await simulation.getByRole("button", { name: "Start exam" }).click();
  await expect(simulation.getByText(examItem.stem.en)).toBeVisible();
  await expect(simulation.getByText(examItem.feedback.en)).toHaveCount(0);
  await capture(page, "stage-3-simulation.png");
  await simulation.getByRole("button", { name: "Close preview", exact: true }).click();
  await page.getByRole("tab", { name: "Exam style", exact: true }).click();
  await page.getByLabel("Exam style notes").fill("Start with a realistic scenario.");
  await page.getByRole("button", { name: "Add example" }).click();
  await page.getByLabel("Example question 1").fill("A realistic scenario followed by an application question.");
  await page.getByRole("button", { name: "Save exam style" }).click();
  await expect(page.getByText("Exam style saved.")).toBeVisible();
  await expect(page.getByLabel("Exam style notes")).toHaveValue(style.style_notes);
  await page.getByRole("heading", { name: "Saved exam style" }).scrollIntoViewIfNeeded();
  await capture(page, "stage-3-style.png");
  await page.reload();
  await page.getByRole("tab", { name: /^Exam Preparation Question Bank/ }).click();
  await page.getByRole("tab", { name: "Exam style", exact: true }).click();
  await expect(page.getByLabel("Exam style notes")).toHaveValue("Start with a realistic scenario.");
  await page.getByRole("button", { name: "Generate Questions" }).click();
  const wizard = page.getByRole("dialog", { name: "Generate questions" });
  const next = wizard.getByRole("button", { name: "Next" });
  await expect(wizard.getByRole("radio", { name: /Exam Preparation Question Bank/ })).toBeChecked();
  await next.click();
  await wizard.getByRole("checkbox", { name: /Random variables/ }).check();
  await next.click();
  await expect(wizard.getByLabel("Exam style notes")).toHaveValue(style.style_notes);
  await next.click();
  await expect(wizard.getByText("1 planned AI call")).toBeVisible();
  expect(writes).toHaveLength(1);
  await capture(page, "stage-3-confirmation.png");
  await wizard.getByRole("button", { name: "Confirm and generate" }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body).toMatchObject({ bank: "exam", objective_ids: ["c:random"], confirmed_calls: 1 });
  await wizard.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("dark");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await expect(page.getByLabel("ملاحظات أسلوب الامتحان")).toHaveValue(style.style_notes);
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme");
  await page.getByLabel("ملاحظات أسلوب الامتحان").scrollIntoViewIfNeeded();
  await capture(page, "stage-3-style-ar-dark.png");

  if (comparisonDir) {
    const demo = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await demo.goto("https://notch-demo.vercel.app/instructor/question-bank", { waitUntil: "domcontentloaded" });
    await demo.getByRole("combobox", { name: "Appearance" }).selectOption("light");
    await capture(demo, "demo-stage-2-dashboard.png");
    await demo.getByRole("button", { name: /^View PQ-/ }).first().click();
    const demoDetails = demo.getByRole("dialog", { name: "Question details" });
    await demoDetails.getByRole("button", { name: /Lecture .*Slide/ }).click();
    await expect(demo.getByRole("dialog", { name: "Source evidence" })).toBeVisible();
    await capture(demo, "demo-stage-2-source.png");
    await demo.getByRole("dialog", { name: "Source evidence" }).getByRole("button", { name: "Close" }).click();
    await demoDetails.getByRole("button", { name: "Close" }).click();
    await demo.getByRole("tab", { name: /^Exam Preparation Question Bank/ }).click();
    await demo.getByRole("button", { name: "Preview Exam Simulation" }).click();
    const demoSimulation = demo.getByRole("dialog", { name: "Exam simulation preview" });
    await demoSimulation.getByRole("button", { name: "Start exam" }).click();
    await capture(demo, "demo-stage-3-simulation.png");
    await demoSimulation.getByRole("button", { name: "Close preview", exact: true }).click();
    await demo.getByRole("tab", { name: "Exam style", exact: true }).click();
    await demo.getByText("Option 1 · Upload previous exams").scrollIntoViewIfNeeded();
    await capture(demo, "demo-stage-3-style.png");
    await demo.getByRole("button", { name: "Generate Questions" }).click();
    const demoWizard = demo.getByRole("dialog", { name: "Generate questions" });
    const demoNext = demoWizard.getByRole("button", { name: "Next" });
    await demoNext.click();
    await demoWizard.getByRole("tab", { name: "All approved concepts" }).click();
    await demoNext.click();
    await demoNext.click();
    await capture(demo, "demo-stage-3-confirmation.png");
    await demo.close();
  }
});
