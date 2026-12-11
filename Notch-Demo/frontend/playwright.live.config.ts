import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: /live-(client|screens|graph|pdf-review|signout|qbank|student-bank|course|session-studio|lab-approvals|personalization).spec.ts/,
  workers: 1,
  timeout: 45000,
  use: { baseURL: "http://127.0.0.1:3019", headless: true, channel: "chromium", viewport: { width: 1280, height: 900 }, screenshot: "only-on-failure", trace: "retain-on-failure" },
  outputDir: "./test-results/live",
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3019",
    url: "http://127.0.0.1:3019/login",
    env: { NEXT_PUBLIC_API_MODE: "live" },
    reuseExistingServer: false,
    timeout: 60000,
  },
});
