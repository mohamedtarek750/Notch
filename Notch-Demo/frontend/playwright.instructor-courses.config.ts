import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "instructor-courses-ui.spec.ts",
  workers: 1,
  timeout: 45000,
  use: { baseURL: "http://127.0.0.1:3022", headless: true, channel: "chrome", viewport: { width: 1440, height: 1000 }, screenshot: "only-on-failure", trace: "retain-on-failure" },
  outputDir: "./test-results/instructor-courses",
  webServer: { command: "npm run dev -- --hostname 127.0.0.1 --port 3022", url: "http://127.0.0.1:3022/instructor/courses", env: { NEXT_PUBLIC_API_MODE: "", NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE: "1" }, reuseExistingServer: false, timeout: 60000 },
});
