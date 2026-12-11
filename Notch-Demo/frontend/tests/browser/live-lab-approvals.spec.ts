import { expect, test } from "@playwright/test";

const name = { en: "Test person", ar: "شخص الاختبار" };
const reviewer = { id: "i", role: "instructor", name, courses: [{ course_id: "C1", access_role: "instructor", consent: "none", can_review: true, can_publish: true }] };
const catalog = { items: [{ id: "C1", code: "C1", title: { en: "Test course", ar: "مقرر الاختبار" } }], next_cursor: null };

test("Published tree: the instructor enables a lab per published concept and the choice is saved", async ({ page }) => {
  const labs = {
    labs: [{ id: "function-derivative", title: { en: "Function and derivative explorer", ar: "مستكشف الدالة والمشتقة" } },
      { id: "activation-gradient", title: { en: "Activation function and gradient-step lab", ar: "مختبر دالة التنشيط وخطوة التدرّج" } }],
    concepts: [{ concept_id: "k1", label: { en: "Derivatives", ar: "المشتقات" }, labs: [] as string[] },
      { concept_id: "k2", label: { en: "Neurons", ar: "العصبونات" }, labs: ["activation-gradient"] }],
  };
  const writes: { method: string; path: string; body: unknown; csrf: string | undefined }[] = [];
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() !== "GET") writes.push({ method: request.method(), path, body: request.postDataJSON(), csrf: request.headers()["x-csrftoken"] });
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === "/auth/csrf") return route.fulfill({ status: 204, headers: { "Set-Cookie": "csrftoken=token; Path=/; SameSite=Lax" } });
    if (path === "/me") return json(reviewer);
    if (path === "/courses") return json(catalog);
    if (path === "/courses/C1/materials") return json({ items: [], next_cursor: null });
    if (path === "/courses/C1/knowledge/builds") return json({ items: [], request: null });
    if (path === "/courses/C1/knowledge/confidence") return json({ threshold: 80, concepts: [], publish_error: null });
    if (path === "/courses/C1/knowledge/proposal") return json({ proposal_id: null, build_job_id: null, concepts: [], edges: [] });
    if (path === "/courses/C1/labs") {
      if (request.method() === "PUT") {
        const approvals = (request.postDataJSON() as { approvals: { concept_id: string; lab_id: string }[] }).approvals;
        labs.concepts = labs.concepts.map(concept => ({ ...concept, labs: approvals.filter(a => a.concept_id === concept.concept_id).map(a => a.lab_id) }));
      }
      return json(labs);
    }
    return json({ code: "not_mocked" }, 404);
  });
  await page.goto("/instructor/courses/C1/semester");
  await page.getByRole("tab", { name: "Concept Management" }).click();
  await page.getByRole("tab", { name: "Published tree" }).click();
  const card = page.getByTestId("lab-approvals");
  await expect(card.getByRole("checkbox", { name: "Activation function and gradient-step lab · Neurons" })).toBeChecked();
  const derivative = card.getByRole("checkbox", { name: "Function and derivative explorer · Derivatives" });
  await expect(derivative).not.toBeChecked();
  await derivative.check();
  await card.getByRole("button", { name: "Save labs" }).click();
  await expect(card.getByRole("status")).toHaveText("Saved.");
  expect(writes.filter(write => write.path === "/courses/C1/labs")).toEqual([{ method: "PUT", path: "/courses/C1/labs", csrf: "token",
    body: { approvals: [{ concept_id: "k1", lab_id: "function-derivative" }, { concept_id: "k2", lab_id: "activation-gradient" }] } }]);
  await page.reload();
  await page.getByRole("tab", { name: "Concept Management" }).click();
  await page.getByRole("tab", { name: "Published tree" }).click();
  await expect(page.getByTestId("lab-approvals").getByRole("checkbox", { name: "Function and derivative explorer · Derivatives" })).toBeChecked();
});
