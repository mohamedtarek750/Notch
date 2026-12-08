import pg from "pg";
import { runConfidenceEvaluations } from "./confidence";
import { db, drainCourse } from "./reference";
import { HANDLERS } from "./handlers";
import { Stopped, failure } from "./errors";
import { MAX_FAILURES, claim, complete, fail, heartbeat, release, retryLater, type ClaimedJob } from "./jobs";
import { counting, type ModelClient } from "./model";
import { errors, load, type Kind } from "./schemas";
import { Idle, idleEnabled, signalWake } from "./wake";

export const POLL_MS = 5000;
const kinds = Object.keys(HANDLERS) as Kind[];
/** Kinds a person is waiting on. Their own lane keeps them from queuing behind long bank or build runs. */
export const INTERACTIVE_KINDS: readonly Kind[] = ["tutor_answer"];

export type Worker = { sql: pg.Pool; tenantId: string; model: ModelClient };

export function shouldRetryJob(retryable: boolean, quota: boolean, failures: number): boolean {
  return retryable && !quota && failures + 1 < MAX_FAILURES &&
    !(process.env.LLM_PROVIDER === "gemini" && process.env.NOTCH_GEMINI_SINGLE_ATTEMPT === "1");
}

/** Log ids, kinds and codes only: never payloads, results or document text. */
const log = (job: ClaimedJob, outcome: string) => console.log(`engine job ${job.id} ${job.kind} ${outcome}`);

export async function runJob(w: Worker, job: ClaimedJob): Promise<void> {
  const step = async () => {
    if (!(await heartbeat(w.sql, job))) throw new Stopped();
  };
  try {
    const { model, used } = counting(w.model);
    const done = await HANDLERS[job.kind](job, { tenantId: w.tenantId, model, used, step });
    if (errors(done.result, load(job.kind, "result")).length) throw new Error("invalid_result");
    await complete(w.sql, job, done.result, done.tokens);
    log(job, "completed");
  } catch (error) {
    if (error instanceof Stopped) {
      await release(w.sql, job);
      return log(job, "stopped");
    }
    const f = failure(error);
    const quota = job.kind === "question_draft" && job.payload.run && f.code === "provider_quota";
    const willRetry = shouldRetryJob(f.retry, Boolean(quota), job.failures);
    if (willRetry) await retryLater(w.sql, job, f.code, f.message);
    else await fail(w.sql, job, f.code, f.message);
    log(job, `${willRetry ? "retry/" : ""}failed ${f.code}`);
  }
}

/** Run every ready nb_engine_job, then drain ready km_build_jobs with the reference `drainCourse`. */
export async function runReady(w: Worker): Promise<number> {
  let count = 0;
  for (let job = await claim(w.sql, kinds); job; job = await claim(w.sql, kinds)) {
    await runJob(w, job);
    count++;
  }
  const courses = await db.tenant(w.tenantId).query<{ course_id: string }>(
    `SELECT DISTINCT course_id FROM km_build_jobs WHERE tenant_id=$1 AND status IN ('queued','processing')
       AND next_attempt <= now() AND (lease_until IS NULL OR lease_until < now())`,
    [w.tenantId],
  );
  for (const { course_id } of courses.rows) await drainCourse(w.tenantId, course_id);
  await runConfidenceEvaluations(w.tenantId, w.model);
  return count;
}

/** One manually supervised step. Never drain the shared queue in a controlled run. */
export function controlledStage(): "academic" | "teaching" {
  if (!process.env.NOTCH_CONTROLLED_BUDGET_FILE || process.env.NOTCH_GEMINI_SINGLE_ATTEMPT !== "1")
    throw new Error("controlled_budget_configuration_required");
  const stage = process.env.NOTCH_CONTROLLED_STAGE;
  if (stage !== "academic" && stage !== "teaching") throw new Error("controlled_budget_configuration_required");
  return stage;
}

export function controlledKinds(stage: "academic" | "teaching"): readonly Kind[] {
  return stage === "teaching" ? INTERACTIVE_KINDS : kinds.filter(kind => kind !== "tutor_answer");
}

export async function runControlledOnce(w: Worker): Promise<void> {
  const stage = controlledStage();
  const job = await claim(w.sql, controlledKinds(stage));
  if (job) return runJob(w, job);
  if (stage === "teaching") return;
  const course = await db.tenant(w.tenantId).query<{ course_id: string }>(
    `SELECT course_id FROM km_build_jobs WHERE tenant_id=$1 AND status IN ('queued','processing')
      AND next_attempt <= now() AND (lease_until IS NULL OR lease_until < now()) ORDER BY created_at LIMIT 1`,
    [w.tenantId],
  );
  if (course.rows[0]) return drainCourse(w.tenantId, course.rows[0].course_id, 1);
  await runConfidenceEvaluations(w.tenantId, w.model, 1);
}

/** Run every ready interactive job (tutor answers). Claims use SKIP LOCKED, so this lane and the
 * main loop never take the same job. */
export async function runInteractive(w: Worker): Promise<number> {
  let count = 0;
  for (let job = await claim(w.sql, INTERACTIVE_KINDS); job; job = await claim(w.sql, INTERACTIVE_KINDS)) {
    await runJob(w, job);
    count++;
  }
  return count;
}

/** Wake on `NOTIFY engine_jobs` from Django, and poll every 5 s as the fallback. Two lanes run side by
 * side: the main loop (every kind, then builds and confidence) and the interactive lane (tutor answers). */
export async function runForever(w: Worker, url: string): Promise<never> {
  if (idleEnabled()) return runIdleAware(w);
  const listener = new pg.Client({ connectionString: url });
  await listener.connect();
  const sleepers = new Set<() => void>();
  listener.on("notification", () => {
    for (const wake of [...sleepers]) wake();
  });
  await listener.query("LISTEN engine_jobs");
  const sleep = () =>
    new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        sleepers.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, POLL_MS);
      sleepers.add(wake);
    });
  const lane = async (name: string, pass: () => Promise<unknown>): Promise<never> => {
    for (;;) {
      try {
        await pass();
      } catch (error) {
        console.error(`engine ${name} loop error:`, (error as Error)?.name ?? "error");
      }
      await sleep();
    }
  };
  return Promise.race([lane("main", () => runReady(w)), lane("interactive", () => runInteractive(w))]);
}

/** Whether the engine still has work it will pick up soon: a claimable job (same rule as `claim`, so a
 * run blocked by a quota failure does not count), a graph build, or a concept evaluation. */
export async function enginePending(w: Worker, withinSeconds: number): Promise<boolean> {
  const { rows: [jobs] } = await w.sql.query<{ busy: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM nb_engine_job candidate
       WHERE candidate.status IN ('queued','processing')
         AND candidate.next_attempt <= now() + $1 * interval '1 second'
         AND (candidate.payload->'run' IS NULL OR NOT EXISTS (
           SELECT 1 FROM nb_engine_job previous
           WHERE previous.course_id = candidate.course_id AND previous.kind = candidate.kind
             AND previous.payload->'run'->>'id' = candidate.payload->'run'->>'id'
             AND (previous.payload->'run'->>'position')::integer < (candidate.payload->'run'->>'position')::integer
             AND previous.status = 'failed' AND previous.error_code IN ('provider_quota','budget_exceeded')
             AND previous.payload->'run'->>'acknowledged' IS NULL))) AS busy`,
    [withinSeconds],
  );
  if (jobs?.busy) return true;
  const { rows: [other] } = await db.tenant(w.tenantId).query<{ busy: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM km_build_jobs WHERE tenant_id=$1 AND status IN ('queued','processing'))
         OR EXISTS (SELECT 1 FROM nb_concept_evaluation WHERE tenant_id=$1 AND status IN ('queued','processing')) AS busy`,
    [w.tenantId],
  );
  return Boolean(other?.busy);
}

/** The idle-aware loop (NOTCH_WAKE_FILE and NOTCH_IDLE_AFTER_SECONDS set, see ./wake): no LISTEN
 * connection, which a suspending database would drop; each lane polls every 5 s while active and only
 * checks the wake file while idle. When the main lane has done work and goes idle it touches the wake
 * file, so the publication workers pick the results up. */
async function runIdleAware(w: Worker): Promise<never> {
  const within = Number(process.env.NOTCH_IDLE_AFTER_SECONDS ?? 0);
  const lane = async (name: string, pass: () => Promise<number>, announce: boolean): Promise<never> => {
    let worked = false;
    const idle = new Idle(
      async () => {
        const busy = await enginePending(w, within);
        if (busy) worked = true;
        return busy;
      },
      () => {
        if (announce && worked) signalWake();
        worked = false;
      },
    );
    for (;;) {
      try {
        const count = await pass();
        if (count > 0) worked = true;
        idle.note(count > 0);
      } catch (error) {
        console.error(`engine ${name} loop error:`, (error as Error)?.name ?? "error");
      }
      await idle.nap(POLL_MS);
    }
  };
  return Promise.race([lane("main", () => runReady(w), true), lane("interactive", () => runInteractive(w), false)]);
}
