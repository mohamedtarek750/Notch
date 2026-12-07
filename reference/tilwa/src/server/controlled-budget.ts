/** Local, opt-in request ledger for a manually supervised Gemini verification run. */
import { closeSync, existsSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

type Stage = "academic" | "teaching";
type Entry = { id: string; kind: string; model: string; started: string; status: "attempted" | "succeeded" | "failed"; inputTokens?: number; outputTokens?: number; totalTokens?: number };
type Ledger = Record<Stage, { limit: number; entries: Entry[] }>;

function configured(): { path: string; stage: Stage } | null {
  const path = process.env.NOTCH_CONTROLLED_BUDGET_FILE;
  if (!path) return null;
  const stage = process.env.NOTCH_CONTROLLED_STAGE;
  if (process.env.NOTCH_GEMINI_SINGLE_ATTEMPT !== "1" || (stage !== "academic" && stage !== "teaching"))
    throw new Error("controlled_budget_configuration_required");
  return { path, stage };
}

function edit(path: string, change: (ledger: Ledger) => void): void {
  const lock = path + ".lock";
  let handle: number;
  try { handle = openSync(lock, "wx"); }
  catch { throw new Error("controlled_budget_locked"); }
  try {
    const ledger = JSON.parse(readFileSync(path, "utf8")) as Ledger;
    for (const name of ["academic", "teaching"] as const) {
      const value = ledger[name];
      if (!value || !Number.isSafeInteger(value.limit) || value.limit < 0 || !Array.isArray(value.entries))
        throw new Error("controlled_budget_invalid");
    }
    change(ledger);
    const tmp = join(dirname(path), ".controlled-budget-" + randomUUID() + ".tmp");
    try { writeFileSync(tmp, JSON.stringify(ledger, null, 2) + "\n", { flag: "wx" }); renameSync(tmp, path); }
    finally { if (existsSync(tmp)) unlinkSync(tmp); }
  } finally { closeSync(handle); unlinkSync(lock); }
}

/** Reserve before every external request. Failed calls still consume one slot. */
export function reserveExternalRequest(kind: string, model: string): string | null {
  const config = configured();
  if (!config) return null;
  if (kind.startsWith("generation-") && (kind === "generation-tutor") !== (config.stage === "teaching"))
    throw new Error("controlled_budget_stage_mismatch");
  if (kind === "ocr" && config.stage !== "academic") throw new Error("controlled_budget_stage_mismatch");
  const id = randomUUID();
  edit(config.path, ledger => {
    const budget = ledger[config.stage];
    if (budget.entries.length >= budget.limit) throw new Error("controlled_budget_exhausted");
    budget.entries.push({ id, kind, model, started: new Date().toISOString(), status: "attempted" });
  });
  return id;
}

/** Record only provider usage metadata, never prompts, source text, or credentials. */
export function finishExternalRequest(id: string | null, status: "succeeded" | "failed", usage?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }): void {
  if (!id) return;
  const config = configured();
  if (!config) throw new Error("controlled_budget_configuration_required");
  edit(config.path, ledger => {
    const entry = ledger[config.stage].entries.find(item => item.id === id);
    if (!entry || entry.status !== "attempted") throw new Error("controlled_budget_invalid");
    entry.status = status;
    if (Number.isSafeInteger(usage?.promptTokenCount)) entry.inputTokens = usage!.promptTokenCount;
    if (Number.isSafeInteger(usage?.candidatesTokenCount)) entry.outputTokens = usage!.candidatesTokenCount;
    if (Number.isSafeInteger(usage?.totalTokenCount)) entry.totalTokens = usage!.totalTokenCount;
  });
}

export async function trackedExternalRequest<T extends { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } }>(kind: string, model: string, call: () => Promise<T>): Promise<T> {
  const id = reserveExternalRequest(kind, model);
  let result: T;
  try {
    result = await call();
  } catch (error) {
    finishExternalRequest(id, "failed");
    throw error;
  }
  finishExternalRequest(id, "succeeded", result.usageMetadata);
  return result;
}
