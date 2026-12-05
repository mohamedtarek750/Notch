import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";

const course = "/student/courses/C1";
const words = (en: string, ar: string) => ({ en, ar });
const title = words("Probability", "الاحتمالات");
const emptyTitle = words("Conditional probability", "الاحتمال الشرطي");
const examTitle = words("Random variables", "المتغيرات العشوائية");
const choices = [{ id: "a", text: words("One half", "النصف") }, { id: "b", text: words("One quarter", "الربع") }];
const screenshotDir = process.env.STUDENT_BANK_COMPARISON_DIR;
async function capture(page: Page, filename: string) {
  if (screenshotDir) await page.screenshot({ path: join(screenshotDir, filename), animations: "disabled" });
}

test("student practice advances mastery and completed exam questions drive readiness", async ({ page, browser }) => {
  let published = false;
  let practiced = false;
  let finished = false;
  let delivered = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=test; Path=/" } });
    if (path === "/me") return json({ id: "s", role: "student", name: words("Test student", "طالب تجريبي"), courses: [{ course_id: "C1", access_role: "student", consent: "active" }] });
    if (path === "/courses") return json({ items: [{ id: "C1", code: "C1", title }], next_cursor: null });
    if (path.endsWith("/path")) return json({
      has_practice_questions: published,
      objectives: published ? [{ objective: { id: "c:one", title }, mastery: practiced ? 0.65 : 0.2, assessed: practiced, unlocked: true, practice_available: true }] : [],
      unavailable_concepts: [{ id: "empty", title: emptyTitle }],
      ...(published && !practiced ? { next: { next_objective_id: "c:one", reason_code: "continue" } } : {}),
    });
    if (path.endsWith("/practice/next")) return json({ delivery_id: `practice-id-${++delivered}`, objective_id: "c:one", kind: "choice", prompt: words("What is the probability of heads?", "ما احتمال ظهور الصورة؟"), options: choices, hints_available: 1 });
    if (path.endsWith("/hints")) return json({ hint: words("Count the equally likely outcomes.", "عدّ النتائج المتساوية الاحتمال."), hint_level: 1 });
    if (path.endsWith("/attempts")) {
      if (request.postDataJSON().context === "mock") return json({ event_id: "mock-event", duplicate: false });
      if (request.postDataJSON().delivery_id === "practice-id-1") return json({ event_id: "assisted-event", duplicate: false, is_correct: true, correct_option_id: "a", feedback: words("There are two equally likely outcomes.", "هناك نتيجتان متساويتان في الاحتمال."), mastery: 0.2 });
      practiced = true;
      return json({ event_id: "practice-event", duplicate: false, is_correct: true, correct_option_id: "a", feedback: words("There are two equally likely outcomes.", "هناك نتيجتان متساويتان في الاحتمال."), mastery: 0.65 });
    }
    if (path.endsWith("/exam-plan")) return json({ error: { code: "not_found" } }, 404);
    if (path.endsWith("/readiness")) return json({
      exam_id: "exam-preparation", readiness: finished ? 1 : null, planned_questions: 1, covered_weight: 1, assessed_weight: finished ? 1 : 0, total_weight: 1,
      concepts: [{ concept_id: "exam", title: examTitle, questions: 1 }],
      by_concept: [{ concept_id: "exam", title: examTitle, questions: 1, weight: 1, score: finished ? 1 : null }],
    });
    if (path.endsWith("/mock-exams/exam-preparation/start")) return json([{ delivery_id: "exam-id", objective_id: "c:exam", kind: "transfer", prompt: words("What is the expected result on a fair coin?", "ما النتيجة المتوقعة لعملة عادلة؟"), options: choices }]);
    if (path.endsWith("/mock-exams/exam-preparation/finish")) { finished = true; return json({ score: 1, readiness: 1 }); }
    return json({ items: [], next_cursor: null });
  });

  await page.goto(`${course}/progress`);
  await expect(page.getByText("No practice questions have been published for this course yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue learning" })).toHaveCount(0);
  published = true;
  await page.reload();
  await expect(page.getByText("Practice unavailable")).toBeVisible();
  await expect(page.getByText("Not assessed yet")).toBeVisible();
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("light");
  await capture(page, "stage-4-progress.png");
  await page.getByRole("link", { name: "Continue learning" }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await expect(page.getByText("There are two equally likely outcomes.")).toHaveCount(0);
  await page.getByRole("button", { name: "Hint", exact: true }).click();
  await expect(page.getByText("Count the equally likely outcomes.")).toBeVisible();
  await page.getByRole("button", { name: /One half/ }).click();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByText("There are two equally likely outcomes.")).toBeVisible();
  await expect(page.getByText("20% · from your answers")).toBeVisible();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: /One half/ }).click();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByText("65% · from your answers")).toBeVisible();
  await capture(page, "stage-4-practice.png");
  await page.getByRole("link", { name: "See my progress" }).click();
  await expect(page.getByText("65%", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Exam readiness", exact: true }).click();
  await expect(page.getByText("Complete a mock for an estimate.")).toBeVisible();
  await page.getByRole("link", { name: "Continue to mock exam" }).click();
  await page.getByRole("button", { name: "Start mock exam" }).click();
  await expect(page.getByText("What is the expected result on a fair coin?")).toBeVisible();
  await page.getByRole("radio", { name: "One half" }).check();
  await capture(page, "stage-4-mock.png");
  await page.getByRole("button", { name: "Submit mock exam" }).click();
  await expect(page.getByText("Mock exam completed")).toBeVisible();
  await page.getByRole("link", { name: "View exam readiness" }).click();
  await expect(page.getByText("Based on assessed topics in your latest mock.")).toBeVisible();
  await capture(page, "stage-4-readiness.png");
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("dark");
  await page.getByRole("button", { name: "Switch to Arabic" }).click();
  await expect(page.getByText("الاستعداد وفق الاختبار التجريبي")).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-notch-theme");
  await capture(page, "stage-4-readiness-ar-dark.png");

  if (screenshotDir) {
    const demo = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await demo.goto("https://notch-demo.vercel.app/student/courses/python/progress", { waitUntil: "domcontentloaded" });
    const preferences = demo.getByRole("dialog", { name: "A learning space that fits you" });
    for (const action of ["Continue", "Continue", "Create my learning space"]) {
      await preferences.getByRole("radio").first().check();
      await preferences.getByRole("button", { name: action, exact: true }).click();
    }
    await demo.getByRole("combobox", { name: "Appearance" }).selectOption("light");
    await expect(demo.getByRole("heading", { level: 1 })).toBeVisible();
    await capture(demo, "demo-stage-4-progress.png");
    await demo.goto("https://notch-demo.vercel.app/student/st9?conceptId=PY-REC", { waitUntil: "domcontentloaded" });
    await demo.getByRole("button", { name: /A base case/ }).click();
    await demo.getByRole("button", { name: "Check answer" }).click();
    await capture(demo, "demo-stage-4-practice.png");
    for (const [screen, name] of [["st14", "readiness"], ["st15", "mock"]] as const) {
      await demo.goto(`https://notch-demo.vercel.app/student/${screen}`, { waitUntil: "domcontentloaded" });
      await demo.getByRole("combobox", { name: "Appearance" }).selectOption("light");
      await expect(demo.getByRole("heading", { level: 1 })).toBeVisible();
      await capture(demo, `demo-stage-4-${name}.png`);
    }
    await demo.close();
  }
});
