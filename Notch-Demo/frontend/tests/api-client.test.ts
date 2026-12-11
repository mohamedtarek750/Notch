import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, createApiClient } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import { studentHomePreviewResponse } from "@/services/student-home-preview";
import { updateTeachingCanvas } from "@/services/teaching-canvas";

const originalMode = process.env.NEXT_PUBLIC_API_MODE;
beforeEach(() => { process.env.NEXT_PUBLIC_API_MODE = "live"; });
afterEach(() => {
  if (originalMode === undefined) delete process.env.NEXT_PUBLIC_API_MODE;
  else process.env.NEXT_PUBLIC_API_MODE = originalMode;
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("student Home preview follows read contracts only in development", async () => {
  const environment = process.env as Record<string, string | undefined>;
  const mode = environment.NODE_ENV;
  const preview = process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW;
  const previewState = process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE;
  try {
    environment.NODE_ENV = "development";
    process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW = "1";
    const client = createApiClient({ fetch: async () => { throw new Error("preview reads should not hit the backend"); } });
    const account = await client.me();
    const courses = await client.courses();
    const currentCourses = await client.request<{ term: { id: string; is_current: boolean }; items: { id: string; resume: null }[] }>("/me/courses");
    const currentTerm = await client.request<{ term: { id: string; is_current: boolean } }>("/academic-terms/current");
    const courseId = courses.items[0].id;
    const [path, overview, activity, planner, recommendation] = await Promise.all([client.path(courseId), client.learningOverview(), client.learningActivity(), client.planner(), client.nextActivity(courseId)]);
    assert.equal(account.role, "student");
    assert.equal(account.courses[0].course_id, courseId);
    assert.equal(currentCourses.term.id, currentTerm.term.id);
    assert.equal(currentCourses.term.is_current, true);
    assert.deepEqual(currentCourses.items.map(item => item.id), [courseId]);
    assert.equal(currentCourses.items[0].resume, null);
    assert.equal(currentTerm.term.id, courses.items[0].term?.id);
    assert.equal(currentTerm.term.is_current, true);
    const structure = await client.structure(courseId);
    assert.deepEqual(structure.lectures.map(session => session.academic_order), [1, 2]);
    assert.ok(path.next?.next_objective_id);
    assert.equal(recommendation.objective_id, "functions");
    assert.equal(recommendation.activity, "practice");
    assert.equal(overview.courses[0].total, Object.values(overview.courses[0].bands).reduce((sum, value) => sum + value, 0));
    assert.ok(overview.summary.mastery.assessed_concepts > 0);
    process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE = "insufficient-evidence";
    const insufficient = await client.learningOverview();
    assert.equal(insufficient.summary.mastery.value, null);
    assert.equal(insufficient.summary.mastery.assessed_concepts, 0);
    assert.equal(insufficient.summary.coverage.assessed, 0);
    assert.equal(insufficient.courses[0].bands.not_assessed, insufficient.courses[0].total);
    assert.deepEqual(insufficient.courses[0].focus, []);
    await assert.rejects(client.nextActivity(courseId), (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === "no_learning_recommendation");
    assert.ok(activity.days.every(day => day.date && Number.isInteger(day.total)));
    assert.ok(activity.streak.current_days >= 0);
    assert.ok(planner.items.every(item => item.course_id === courseId));
    assert.equal(planner.adaptive_items[0].status, "active");
    assert.equal(studentHomePreviewResponse(`/courses/${courseId}/announcements`, "GET")?.status, 503);
    assert.equal(studentHomePreviewResponse(`/me/planner/${planner.adaptive_items[0].id}/self-report`, "POST")?.status, 409);
    assert.equal(studentHomePreviewResponse("/auth/login", "POST")?.status, 409);
    await assert.rejects(client.tutor(courseId, { question: "preview" }), /live writes and AI requests are disabled/);
    environment.NODE_ENV = "production";
    assert.equal(studentHomePreviewResponse("/me", "GET"), null);
  } finally {
    if (mode === undefined) delete environment.NODE_ENV; else environment.NODE_ENV = mode;
    if (preview === undefined) delete process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW; else process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW = preview;
    if (previewState === undefined) delete process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE; else process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE = previewState;
  }
});

test("interactive teacher fixture requires its own development flag", async () => {
  const environment = process.env as Record<string, string | undefined>;
  const original = {
    node: environment.NODE_ENV,
    home: environment.NEXT_PUBLIC_STUDENT_HOME_PREVIEW,
    teacher: environment.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW,
  };
  try {
    environment.NODE_ENV = "development";
    environment.NEXT_PUBLIC_STUDENT_HOME_PREVIEW = "1";
    environment.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW = "1";
    const client = createApiClient({ fetch: async () => { throw new Error("scripted preview must stay local"); } });
    const response = await client.tutor("preview-functions", { purpose: "official", objective_id: "functions", question: "Functions", structured: true });
    assert.ok("answer" in response);
    if ("answer" in response) {
      assert.match(response.answer.answer?.text ?? "", /scripted teaching content, not a live AI response/);
      assert.ok(response.answer.answer?.sections?.every(section => section.evidence_ids.includes("preview-only")));
    }
    environment.NODE_ENV = "production";
    assert.equal(studentHomePreviewResponse("/courses/preview-functions/tutor", "POST"), null);
  } finally {
    for (const [key, value] of Object.entries({ NODE_ENV: original.node, NEXT_PUBLIC_STUDENT_HOME_PREVIEW: original.home, NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW: original.teacher })) {
      if (value === undefined) delete environment[key]; else environment[key] = value;
    }
  }
});

test("teaching session uses the real course route and the separate preview flag", async () => {
  const environment = process.env as Record<string, string | undefined>;
  const old = { node: environment.NODE_ENV, home: environment.NEXT_PUBLIC_STUDENT_HOME_PREVIEW,
    teacher: environment.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW };
  try {
    environment.NODE_ENV = "development";
    environment.NEXT_PUBLIC_STUDENT_HOME_PREVIEW = "1";
    delete environment.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW;
    assert.equal(studentHomePreviewResponse("/courses/preview-functions/learning/teaching?objective_id=functions", "GET")?.status, 503);
    environment.NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW = "1";
    const client = createApiClient({ fetch: async () => { throw new Error("preview teaching must not reach a backend"); } });
    const first = await client.teachingSession("preview-functions", "functions");
    assert.equal(first.session, null);
    const started = await client.startTeaching("preview-functions", { objective_id: "functions" });
    assert.equal(started.session.canvas.kind, "composable");
    assert.match(started.session.turns[0].text, /not live AI/);
    if (started.session.canvas.kind === "composable") {
      const updated = updateTeachingCanvas(started.session.canvas, "input", 5);
      assert.ok(updated);
      const plot = updated.primitives.find(part => part.kind === "plot");
      const table = updated.primitives.find(part => part.kind === "table");
      assert.deepEqual(plot?.kind === "plot" ? plot.points.at(-1) : null, [5, 10]);
      assert.deepEqual(table?.kind === "table" ? table.rows.at(-1) : null, [5, 10]);
      assert.equal(started.session.canvas.primitives.find(part => part.kind === "slider")?.value, 3);
    }
    const resumed = await client.teachingSession("preview-functions", "functions");
    assert.equal(resumed.session?.id, started.session.id);
    const interacted = await client.teachingAction("preview-functions", started.session.id,
      { action: "interact", component_id: "input", value: 5 });
    assert.equal(interacted.session.waiting, false);
    if (interacted.session.canvas.kind === "composable") {
      const plot = interacted.session.canvas.primitives.find(part => part.kind === "plot");
      assert.deepEqual(plot?.kind === "plot" ? plot.points.at(-1) : null, [5, 10]);
      const table = interacted.session.canvas.primitives.find(part => part.kind === "table");
      assert.deepEqual(table?.kind === "table" ? table.rows.at(-1) : null, [5, 10]);
    }
    const focused = await client.teachingAction("preview-functions", started.session.id, { action: "focus", index: 1 });
    assert.equal(focused.session.focus_index, 1);
    const responded = await client.teachingAction("preview-functions", started.session.id, { action: "respond", text: "An incorrect preview answer" });
    assert.equal(responded.session.strategy, "step_by_step");
    assert.equal(responded.session.turns.at(-2)?.role, "student");
    environment.NODE_ENV = "production";
    assert.equal(studentHomePreviewResponse("/courses/preview-functions/learning/teaching", "POST"), null);
  } finally {
    for (const [key, value] of Object.entries({ NODE_ENV: old.node, NEXT_PUBLIC_STUDENT_HOME_PREVIEW: old.home,
      NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW: old.teacher })) {
      if (value === undefined) delete environment[key]; else environment[key] = value;
    }
  }
});

test("live teaching requests preserve course scope, objective and bounded action keys", async () => {
  const previous = process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW;
  delete process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW;
  const calls: { url: string; method: string; body: unknown }[] = [];
  const client = createApiClient({ readCookie: () => "csrftoken=local-test", fetch: async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return json({ session: null });
  } });
  try {
    await client.teachingSession("C 1", "obj:1");
    await client.startTeaching("C 1", { objective_id: "obj:1", style: "step_by_step" });
    await client.teachingAction("C 1", "session-id", { action: "focus", index: 2 });
    assert.deepEqual(calls.map(call => [call.url, call.method, call.body]), [
      ["/api/v1/courses/C%201/learning/teaching?objective_id=obj%3A1", "GET", null],
      ["/api/v1/courses/C%201/learning/teaching", "POST", { objective_id: "obj:1", style: "step_by_step" }],
      ["/api/v1/courses/C%201/learning/teaching/session-id/actions", "POST", { action: "focus", index: 2 }],
    ]);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW;
    else process.env.NEXT_PUBLIC_STUDENT_HOME_PREVIEW = previous;
  }
});

test("demo is the default and never makes API calls", async () => {
  delete process.env.NEXT_PUBLIC_API_MODE;
  assert.equal(isLiveMode(), false);
  const api = createApiClient({ fetch: async () => { throw new Error("must not fetch"); } });
  await assert.rejects(api.me(), /demo/i);
});

test("login bootstraps CSRF, includes session cookies, and reads the rotated cookie for each write", async () => {
  let cookie = "other=value";
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createApiClient({
    readCookie: () => cookie,
    fetch: async (path, init) => {
      calls.push({ path: String(path), init });
      if (path === "/api/v1/auth/csrf") { cookie = "other=value; csrftoken=first%2Dtoken"; return new Response(null, { status: 204 }); }
      if (path === "/api/v1/auth/login") { cookie = "csrftoken=rotated-token"; return json({ id: "account", role: "student", name: { ar: "اسم", en: "Name" }, courses: [] }); }
      return json({ items: [], next_cursor: null });
    },
  });
  await api.login("student@example.test", "test-password");
  await api.enroll("course / 1");
  await api.me();
  assert.deepEqual(calls.map(c => c.path), ["/api/v1/auth/csrf", "/api/v1/auth/login", "/api/v1/courses/course%20%2F%201/enroll", "/api/v1/me"]);
  assert.equal(new Headers(calls[1].init?.headers).get("X-CSRFToken"), "first-token");
  assert.equal(new Headers(calls[2].init?.headers).get("X-CSRFToken"), "rotated-token");
  assert.equal(new Headers(calls[3].init?.headers).has("X-CSRFToken"), false);
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { email: "student@example.test", password: "test-password" });
  for (const c of calls) { assert.equal(c.init?.credentials, "same-origin"); assert.equal(c.init?.cache, "no-store"); }
});

test("missing CSRF after bootstrap refuses the write", async () => {
  const calls: string[] = [];
  const api = createApiClient({ readCookie: () => "", fetch: async (path) => { calls.push(String(path)); return new Response(null, { status: 204 }); } });
  await assert.rejects(api.login("student@example.test", "test-password"), /CSRF/i);
  assert.deepEqual(calls, ["/api/v1/auth/csrf"]);
});

test("courses paginate; catalog and practice use only contracted paths and payload keys", async () => {
  const calls: { path: string; body: unknown }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => {
    calls.push({ path: String(path), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return json({ items: [], next_cursor: null });
  } });
  await api.courses("cursor /+");
  await api.faculties();
  await api.studyMap("major /1");
  await api.next("CET351", { objective_id: "objective", kind: "critique" });
  await api.attempt("CET351", { delivery_id: "delivery", client_sequence: 12, selected_option_id: "step_a", context: "practice", answer: "private", elapsedMs: 50, email: "private" } as never);
  await api.hint("CET351", { delivery_id: "delivery", client_sequence: 13, answer: "private" } as never);
  assert.deepEqual(calls, [
    { path: "/api/v1/courses?cursor=cursor+%2F%2B", body: undefined },
    { path: "/api/v1/catalog/faculties", body: undefined },
    { path: "/api/v1/catalog/majors/major%20%2F1/study-map", body: undefined },
    { path: "/api/v1/courses/CET351/practice/next", body: { objective_id: "objective", kind: "critique" } },
    { path: "/api/v1/courses/CET351/attempts", body: { delivery_id: "delivery", client_sequence: 12, selected_option_id: "step_a", context: "practice" } },
    { path: "/api/v1/courses/CET351/hints", body: { delivery_id: "delivery", client_sequence: 13 } },
  ]);
});

test("API errors retain status/code/details without retrying unsafe requests", async () => {
  let calls = 0;
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async () => { calls++; return json({ error: { code: "consent_required", message: "Consent required", details: { course_id: "CET351" } } }, 409); } });
  await assert.rejects(api.next("CET351"), (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "consent_required" && e.details?.course_id === "CET351");
  assert.equal(calls, 1);
});

test("non-JSON errors and empty logout responses are handled", async () => {
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path) => path === "/api/v1/auth/logout" ? new Response(null, { status: 204 }) : new Response("upstream unavailable", { status: 503 }) });
  await assert.rejects(api.me(), (e: unknown) => e instanceof ApiError && e.status === 503);
  assert.equal(await api.logout(), undefined);
});

test("learning page reads use contracted paths and encode the objective", async () => {
  const calls: { path: string; method?: string }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => { calls.push({ path: String(path), method: init?.method }); return json({}); } });
  await api.structure("CET 351");
  await api.learningReadiness("CET351", "c:loops & arrays");
  await api.nextActivity("CET351");
  await api.nextActivity("CET351", "objective:loops");
  assert.deepEqual(calls, [
    { path: "/api/v1/courses/CET%20351/learning/structure", method: "GET" },
    { path: "/api/v1/courses/CET351/learning/readiness?objective_id=c%3Aloops+%26+arrays", method: "GET" },
    { path: "/api/v1/courses/CET351/learning/next", method: "GET" },
    { path: "/api/v1/courses/CET351/learning/next?objective_id=objective%3Aloops", method: "GET" },
  ]);
});

test("learning page writes send only contracted keys (no answer text, timing or names)", async () => {
  const calls: { path: string; body: unknown; csrf: string | null }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => {
    calls.push({ path: String(path), body: JSON.parse(String(init?.body)), csrf: new Headers(init?.headers).get("X-CSRFToken") });
    return json({ event_id: "e1", duplicate: false }, 201);
  } });
  await api.prerequisiteWarning("CET351", { target_objective_id: "c:b", prerequisite_objective_id: "c:a", decision: "shown", client_sequence: 7, answer: "private", elapsedMs: 9, name: "x" } as never);
  await api.explanationShown("CET351", { job_id: "6f1c1f9e-0000-4000-8000-000000000001", objective_id: "c:b", style: "analogy", client_sequence: 8, question: "private" } as never);
  await api.explanationShown("CET351", { job_id: "6f1c1f9e-0000-4000-8000-000000000002", objective_id: "c:b", style: "summary", regenerated: true, client_sequence: 9 });
  assert.deepEqual(calls, [
    { path: "/api/v1/courses/CET351/learning/prerequisite-warnings", csrf: "token", body: { target_objective_id: "c:b", prerequisite_objective_id: "c:a", decision: "shown", client_sequence: 7 } },
    { path: "/api/v1/courses/CET351/learning/explanations", csrf: "token", body: { job_id: "6f1c1f9e-0000-4000-8000-000000000001", objective_id: "c:b", style: "analogy", regenerated: false, client_sequence: 8 } },
    { path: "/api/v1/courses/CET351/learning/explanations", csrf: "token", body: { job_id: "6f1c1f9e-0000-4000-8000-000000000002", objective_id: "c:b", style: "summary", regenerated: true, client_sequence: 9 } },
  ]);
});

test("studio events send only the contracted keys of their type (Phase 8)", async () => {
  const calls: { path: string; body: unknown }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => {
    calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
    return json({ recorded: false });
  } });
  await api.studioEvent("CET351", { event_type: "preference_changed", preference: "style", value: "analogy", text: "private", duration_ms: 4 } as never, 11);
  await api.studioEvent("CET351", { event_type: "lab_interaction", teaching_session_id: "s1", lab_id: "function-derivative", action: "used", seconds: 3 } as never, 12);
  await api.studioEvent("CET351", { event_type: "teaching_checkpoint", teaching_session_id: "s1", delivery_id: "d1" }, 13);
  assert.deepEqual(calls, [
    { path: "/api/v1/courses/CET351/learning/studio-events", body: { event_type: "preference_changed", preference: "style", value: "analogy", client_sequence: 11 } },
    { path: "/api/v1/courses/CET351/learning/studio-events", body: { event_type: "lab_interaction", teaching_session_id: "s1", lab_id: "function-derivative", action: "used", client_sequence: 12 } },
    { path: "/api/v1/courses/CET351/learning/studio-events", body: { event_type: "teaching_checkpoint", teaching_session_id: "s1", delivery_id: "d1", client_sequence: 13 } },
  ]);
});

test("tutor forwards style and objective_id only when given and returns the job on 202", async () => {
  const bodies: unknown[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (_path, init) => { bodies.push(JSON.parse(String(init?.body))); return json({ id: "job-1", kind: "tutor_answer", status: "queued" }, 202); } });
  const first = await api.tutor("CET351", { question: "What is a loop?", locale: "en" });
  await api.tutor("CET351", { purpose: "official", question: "What is a loop?", locale: "ar", style: "step_by_step", objective_id: "c:loops" });
  assert.deepEqual(first, { job: { id: "job-1", kind: "tutor_answer", status: "queued" } });
  assert.deepEqual(bodies, [
    { question: "What is a loop?", locale: "en" },
    { purpose: "official", question: "What is a loop?", locale: "ar", style: "step_by_step", objective_id: "c:loops" },
  ]);
});

test("tutor sends structured and detail only for a structured explanation request", async () => {
  const bodies: unknown[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (_path, init) => { bodies.push(JSON.parse(String(init?.body))); return json({ id: "job-1", kind: "tutor_answer", status: "queued" }, 202); } });
  await api.tutor("CET351", { purpose: "official", question: "Recall", objective_id: "c:recall", structured: true, detail: "brief" });
  await api.tutor("CET351", { purpose: "official", question: "Recall", objective_id: "c:recall", structured: true });
  await api.tutor("CET351", { purpose: "official", question: "Recall", objective_id: "c:recall", detail: "brief" });
  assert.deepEqual(bodies, [
    { purpose: "official", question: "Recall", objective_id: "c:recall", structured: true, detail: "brief" },
    { purpose: "official", question: "Recall", objective_id: "c:recall", structured: true, detail: "standard" },
    { purpose: "official", question: "Recall", objective_id: "c:recall" },
  ]);
});

test("diagnosis episodes use the learning diagnosis endpoints with bodies only where accepted", async () => {
  const calls: { path: string; method?: string; body?: unknown }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => { calls.push({ path: String(path), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined }); return json({}); } });
  await api.diagnosis("CET351", "c:recall");
  await api.startDiagnosis("CET351", { target_objective_id: "c:recall", prerequisite_objective_id: "c:matrix" });
  await api.startDiagnosis("CET351", { target_objective_id: "c:recall", prerequisite_objective_id: "c:tp", parent_id: "e1", trigger: "reactive" });
  await api.diagnosisPractice("CET351", "e1");
  await api.diagnosisAction("CET351", "e1", "evaluate");
  assert.deepEqual(calls, [
    { path: "/api/v1/courses/CET351/learning/diagnosis?target_objective_id=c%3Arecall", method: "GET", body: undefined },
    { path: "/api/v1/courses/CET351/learning/diagnosis", method: "POST", body: { target_objective_id: "c:recall", prerequisite_objective_id: "c:matrix", trigger: "proactive" } },
    { path: "/api/v1/courses/CET351/learning/diagnosis", method: "POST", body: { target_objective_id: "c:recall", prerequisite_objective_id: "c:tp", trigger: "reactive", parent_id: "e1" } },
    { path: "/api/v1/courses/CET351/learning/diagnosis/e1/practice", method: "POST", body: undefined },
    { path: "/api/v1/courses/CET351/learning/diagnosis/e1/evaluate", method: "POST", body: undefined },
  ]);
});

test("onboarding draft and completion use the authenticated account endpoints", async () => {
  const calls: { path: string; method?: string; body?: unknown; csrf: string | null }[] = [];
  const api = createApiClient({ readCookie: () => "csrftoken=token", fetch: async (path, init) => {
    calls.push({ path: String(path), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined, csrf: new Headers(init?.headers).get("X-CSRFToken") });
    return json({ draft: {}, completed: false });
  } });
  await api.onboarding();
  await api.saveOnboardingDraft({ learning_language: "mixed", presentations: ["automatic"] });
  await api.completeOnboarding();
  assert.deepEqual(calls, [
    { path: "/api/v1/me/onboarding", method: "GET", body: undefined, csrf: null },
    { path: "/api/v1/me/onboarding", method: "PUT", body: { draft: { learning_language: "mixed", presentations: ["automatic"] } }, csrf: "token" },
    { path: "/api/v1/me/onboarding/complete", method: "POST", body: {}, csrf: "token" },
  ]);
});
