import test from "node:test";
import assert from "node:assert/strict";
import { redirectExpiredSession } from "@/services/session-redirect";
import { createApiClient } from "@/services/api-client";

test("session expiry redirects only portal requests, preserving login and logout errors", () => {
  const paths: string[] = [];
  const previous = globalThis.window;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { pathname: "/student/courses", replace: (path: string) => paths.push(path) } } });
  try {
    redirectExpiredSession(401, "/courses");
    redirectExpiredSession(401, "/auth/login");
    redirectExpiredSession(401, "/auth/logout");
    redirectExpiredSession(403, "/courses");
    window.location.pathname = "/login";
    redirectExpiredSession(401, "/me");
    for (const portal of ["advisor", "instructor"]) { window.location.pathname = `/${portal}/dashboard`; redirectExpiredSession(401, "/courses"); }
    assert.deepEqual(paths, ["/login", "/login", "/login"]);
  } finally { Object.defineProperty(globalThis, "window", { configurable: true, value: previous }); }
});

test("simulated mode does not request or redirect", async () => {
  const mode = process.env.NEXT_PUBLIC_API_MODE;
  process.env.NEXT_PUBLIC_API_MODE = "demo";
  try { await assert.rejects(createApiClient({ fetch: async () => { throw new Error("unexpected request"); } }).me(), /disabled in demo mode/); }
  finally { if (mode === undefined) delete process.env.NEXT_PUBLIC_API_MODE; else process.env.NEXT_PUBLIC_API_MODE = mode; }
});
