import { execFileSync } from "node:child_process";
import path from "node:path";

/** Seeds the task database (POSTGRES_DB, default notch_t09b) before the servers start. */
export default function globalSetup() {
  process.env.T09B_RUN = `r${Date.now()}`;
  const python = process.env.NOTCH_PYTHON ?? "python";
  const script = path.join("Notch-Demo", "frontend", "tests", "live", "seed_django.py");
  execFileSync(python, ["manage.py", "shell", "-c", `exec(open(r'${script}', encoding='utf-8').read())`], {
    cwd: path.resolve(__dirname, "../../../.."),
    env: { ...process.env, POSTGRES_DB: process.env.POSTGRES_DB ?? "notch_t09b", DJANGO_SETTINGS_MODULE: "config.settings.dev" },
    stdio: "inherit",
  });
}
