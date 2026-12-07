// Engine entry. Env: ENGINE_DATABASE_URL (role notch_engine), LLM_PROVIDER (gemini|openai|fake, D30),
// NOTCH_TENANT_ID (default notch, D5). Provider keys and settings live in the engine env only.
// `--once` processes every ready job and exits (tests, cron); otherwise it runs until stopped.
import { installDatabase } from "./database";
import { createModelClient, useEverywhere } from "./model";
import { runControlledOnce, runForever, runReady } from "./worker";

const url = process.env.ENGINE_DATABASE_URL;
if (!url) throw new Error("ENGINE_DATABASE_URL is required");
const sql = installDatabase(url);
const model = createModelClient();
useEverywhere(model);
const worker = { sql, tenantId: process.env.NOTCH_TENANT_ID || "notch", model };

if (process.env.NOTCH_CONTROLLED_BUDGET_FILE && !process.argv.includes("--controlled-once"))
  throw new Error("controlled_budget_requires_controlled_once");

if (process.argv.includes("--controlled-once")) {
  await runControlledOnce(worker);
  console.log("engine: one controlled step processed");
  await sql.end();
} else if (process.argv.includes("--once")) {
  const count = await runReady(worker);
  console.log(`engine: ${count} job(s) processed`);
  await sql.end();
} else {
  await runForever(worker, url);
}
