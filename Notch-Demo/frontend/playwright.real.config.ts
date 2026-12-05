import { defineConfig } from "@playwright/test";

const python = process.env.T09A_PYTHON ?? "D:/adaptive-learning-platform/.venv/Scripts/python.exe";
export default defineConfig({
  testDir: "./tests/browser/real",
  globalSetup: "./tests/setup/real-global-setup.ts",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3019", headless: true, channel: "chromium",
    viewport: { width: 1280, height: 900 },
    // Real credentials must never enter traces or captured request bodies.
    trace: "off", screenshot: "only-on-failure",
  },
  outputDir: "./test-results/real",
  projects: [
    { name: "student", testMatch: "student.spec.ts" },
    { name: "advisor", testMatch: "advisor.spec.ts" },
  ],
  webServer: [
    { command: `"${python}" tests/setup/real_backend.py serve`, url: "http://127.0.0.1:8010/api/v1/health/", reuseExistingServer: false, timeout: 30000 },
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3019",
      url: "http://127.0.0.1:3019/login", reuseExistingServer: false, timeout: 60000,
      env: { NEXT_PUBLIC_API_MODE: "live", NOTCH_API_PROXY_TARGET: "http://127.0.0.1:8010" },
    },
  ],
});
