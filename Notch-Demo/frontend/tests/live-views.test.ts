import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "@/services/api-client";
import { courseAccess, homeFor, reviewQueue } from "@/services/live-views";
import type { Me, Material } from "@/services/api-types";

const originalMode = process.env.NEXT_PUBLIC_API_MODE;
beforeEach(() => { process.env.NEXT_PUBLIC_API_MODE = "live"; });
afterEach(() => {
  if (originalMode === undefined) delete process.env.NEXT_PUBLIC_API_MODE;
  else process.env.NEXT_PUBLIC_API_MODE = originalMode;
});
const name = { ar: "اسم", en: "Name" };

test("role homes send advisors away from instructor screens", () => {
  assert.equal(homeFor("student"), "/student");
  assert.equal(homeFor("instructor"), "/instructor");
  assert.equal(homeFor("advisor"), "/advisor/ad2");
});

test("course access only returns courses held in the requested role, with review/publish flags", () => {
  const me: Me = { id: "a", role: "instructor", name, courses: [
    { course_id: "C1", access_role: "instructor", consent: "none", can_review: true, can_publish: false },
    { course_id: "C2", access_role: "student", consent: "active" },
    { course_id: "C3", access_role: "instructor", consent: "none" },
  ] };
  assert.deepEqual(courseAccess(me, "instructor").map(c => [c.course_id, c.can_review, c.can_publish]), [["C1", true, false], ["C3", false, false]]);
  assert.deepEqual(courseAccess({ ...me, role: "advisor", courses: [{ course_id: "C9", access_role: "advisor", consent: "none" }] }, "instructor"), []);
});

test("review queue lists only pending pages with their material", () => {
  const materials: Material[] = [
    { id: "m1", title: "Lecture 1", pages: [{ id: "p1", page: 1, status: "pending" }, { id: "p2", page: 2, status: "approved" }] },
    { id: "m2", title: "Lecture 2", pages: [{ id: "p3", page: 1, status: "quarantined" }, { id: "p4", page: 2, status: "pending" }] },
    { id: "m3", title: "No pages" },
  ];
  assert.deepEqual(reviewQueue(materials).map(r => [r.material.id, r.page.id]), [["m1", "p1"], ["m2", "p4"]]);
});

test("path, settings, materials, page review and caseload use contract paths, methods and bodies", async () => {
  const calls: { path: string; method?: string; body?: unknown; csrf: string | null }[] = [];
  const api = createApiClient({
    readCookie: () => "csrftoken=t",
    fetch: async (path, init) => {
      calls.push({ path: String(path), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined, csrf: new Headers(init?.headers).get("X-CSRFToken") });
      return new Response(JSON.stringify({ items: [], next_cursor: null, students: [], tutor_strictness: "hints-only" }), { status: 200 });
    },
  });
  await api.path("C 1");
  await api.settings("C1");
  await api.saveSettings("C1", { tutor_strictness: "answer-allowed" });
  await api.materials("C1", "cur");
  await api.reviewPage("C1", "m1", "p1", { status: "approved" });
  await api.caseload();
  assert.deepEqual(calls.map(c => [c.method ?? "GET", c.path]), [
    ["GET", "/api/v1/courses/C%201/path"],
    ["GET", "/api/v1/courses/C1/settings"],
    ["PUT", "/api/v1/courses/C1/settings"],
    ["GET", "/api/v1/courses/C1/materials?cursor=cur"],
    ["POST", "/api/v1/courses/C1/materials/m1/pages/p1/review"],
    ["GET", "/api/v1/advisor/caseload"],
  ]);
  assert.deepEqual(calls[2].body, { tutor_strictness: "answer-allowed" });
  assert.deepEqual(calls[4].body, { status: "approved" });
  assert.equal(calls[2].csrf, "t");
  assert.equal(calls[5].csrf, null);
});
