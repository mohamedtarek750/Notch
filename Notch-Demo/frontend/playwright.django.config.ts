import { defineConfig } from "@playwright/test";

const python = process.env.NOTCH_PYTHON ?? "python";
const djangoEnv = { ...process.env, POSTGRES_DB: process.env.POSTGRES_DB ?? "notch_t09b", DJANGO_SETTINGS_MODULE: "config.settings.dev" } as Record<string, string>;

/** Live-mode browser tests against a real Django on port 8020 (own database) behind a same-site reverse proxy (tests/live/proxy.mjs). */
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "live-django.spec.ts",
  workers: 1,
  timeout: 60000,
  globalSetup: "./tests/live/global-setup.ts",
  use: { baseURL: "http://127.0.0.1:3020", headless: true, channel: "chromium", viewport: { width: 1280, height: 900 }, screenshot: "only-on-failure", trace: "retain-on-failure" },
  outputDir: "./test-results/django",
  webServer: [
    { command: `${python} manage.py runserver 127.0.0.1:8020 --noreload`, cwd: "../..", url: "http://127.0.0.1:8020/api/v1/health/", env: djangoEnv, reuseExistingServer: false, timeout: 60000 },
    { command: "npm run dev -- --hostname 127.0.0.1 --port 3021", url: "http://127.0.0.1:3021/login", env: { NEXT_PUBLIC_API_MODE: "live" }, reuseExistingServer: false, timeout: 90000 },
    { command: "node tests/live/proxy.mjs", url: "http://127.0.0.1:3020/login", env: { ...process.env, PROXY_PORT: "3020", PROXY_WEB_PORT: "3021", PROXY_API_PORT: "8020" } as Record<string, string>, reuseExistingServer: false, timeout: 30000 },
  ],
});
