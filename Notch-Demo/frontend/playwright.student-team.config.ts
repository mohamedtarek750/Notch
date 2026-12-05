import { defineConfig } from "@playwright/test";
import django from "./playwright.django.config";

const database = process.env.POSTGRES_DB ?? "";
const host = process.env.POSTGRES_HOST ?? "";
if (!/^notch_student_team_[a-z0-9_]{1,32}$/.test(database) || host !== "127.0.0.1" || !process.env.POSTGRES_PORT) {
  throw new Error("Use an explicitly marked, dedicated loopback PostgreSQL database. See DEVELOPMENT_SETUP.md.");
}
if (process.env.LLM_PROVIDER !== "fake") throw new Error("The Student Portal harness requires LLM_PROVIDER=fake.");

const offset = Number(process.env.NOTCH_TEAM_PORT_OFFSET ?? "0");
if (!Number.isInteger(offset) || offset < 0 || offset > 1000) throw new Error("Use an integer port offset from 0 to 1000.");
const apiPort = 8020 + offset;
const webPort = 3021 + offset;
const proxyPort = 3020 + offset;
const python = process.env.NOTCH_PYTHON ?? "python";
const address = (port: number) => `http://127.0.0.1:${port}`;

export default defineConfig({
  ...django,
  globalSetup: "./tests/live/student-team-setup.ts",
  use: { ...django.use, baseURL: address(proxyPort) },
  outputDir: "./test-results/student-team",
  webServer: [
    { command: `"${python}" manage.py runserver 127.0.0.1:${apiPort} --noreload`, cwd: "../..", url: `${address(apiPort)}/api/v1/health/`, reuseExistingServer: false, timeout: 60000 },
    { command: `npm run dev -- ${process.platform === "win32" ? "--webpack " : ""}--hostname 127.0.0.1 --port ${webPort}`, url: `${address(webPort)}/login`, env: { NEXT_PUBLIC_API_MODE: "live" }, reuseExistingServer: false, timeout: 90000 },
    { command: "node tests/live/proxy.mjs", url: `${address(proxyPort)}/login`, env: { PROXY_PORT: String(proxyPort), PROXY_WEB_PORT: String(webPort), PROXY_API_PORT: String(apiPort) }, reuseExistingServer: false, timeout: 30000 },
  ],
});
