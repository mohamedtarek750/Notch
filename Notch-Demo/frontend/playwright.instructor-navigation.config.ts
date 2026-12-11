import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "instructor-navigation-production.spec.ts",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3031",
    headless: true,
    channel: "chrome",
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  outputDir: "./test-results/instructor-navigation-production",
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3031",
    url: "http://127.0.0.1:3031/instructor/courses",
    env: { NEXT_PUBLIC_API_MODE: "" },
    reuseExistingServer: false,
    timeout: 60000,
  },
});
