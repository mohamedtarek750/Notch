import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Kind } from "./schemas";

/** `nb_engine_job` from the engine side (engine-jobs.md). Every write after the claim is fenced
 * by the lease token and `status='processing'`, so a cancel by Django always wins. */
export type ClaimedJob = {
  id: string;
  kind: Kind;
  course_id: string;
  requested_by: string;
  payload: any;
  failures: number;
  token: string;
};

export const MAX_FAILURES = 3;
const LEASE = "interval '6 minutes'";
const RETRY_DELAY = "interval '65 seconds'";

export async function claim(sql: pg.Pool, kinds: readonly Kind[]): Promise<ClaimedJob | undefined> {
  const token = randomUUID();
  const { rows } = await sql.query(
    `UPDATE nb_engine_job SET status='processing', lease_token=$1, lease_until=now()+${LEASE}
     WHERE id = (SELECT candidate.id FROM nb_engine_job candidate
                 WHERE candidate.status IN ('queued','processing') AND candidate.kind = ANY($2::text[])
                   AND candidate.next_attempt <= now() AND (candidate.lease_until IS NULL OR candidate.lease_until < now())
                   AND (candidate.payload->'run' IS NULL OR NOT EXISTS (
                     SELECT 1 FROM nb_engine_job previous
                     WHERE previous.course_id = candidate.course_id AND previous.kind = candidate.kind
                       AND previous.payload->'run'->>'id' = candidate.payload->'run'->>'id'
                       AND (previous.payload->'run'->>'position')::integer < (candidate.payload->'run'->>'position')::integer
                       AND ((previous.status IN ('queued','processing') AND
                             previous.payload->'run'->>'superseded' IS DISTINCT FROM 'true') OR
                            (previous.status = 'failed' AND previous.error_code IN ('provider_quota','budget_exceeded')
                             AND previous.payload->'run'->>'acknowledged' IS NULL))
                   ))
                 ORDER BY candidate.created_at FOR UPDATE OF candidate SKIP LOCKED LIMIT 1)
     RETURNING id, kind, course_id, requested_by, payload, failures`,
    [token, kinds],
  );
  return rows[0] && { ...rows[0], token };
}

/** Extend the lease between steps. False when the job was cancelled or the lease was lost. */
export async function heartbeat(sql: pg.Pool, job: ClaimedJob): Promise<boolean> {
  const { rowCount } = await sql.query(
    `UPDATE nb_engine_job SET lease_until=now()+${LEASE} WHERE id=$1 AND lease_token=$2 AND status='processing'`,
    [job.id, job.token],
  );
  return rowCount === 1;
}

export async function complete(sql: pg.Pool, job: ClaimedJob, result: unknown, tokens: number) {
  await finish(sql, job, "status='completed', result=$3, tokens=$4, error_code=NULL, error_message=NULL", [
    JSON.stringify(result),
    tokens,
  ]);
}

export async function fail(sql: pg.Pool, job: ClaimedJob, code: string, message: string) {
  await finish(sql, job, "status='failed', error_code=$3, error_message=$4", [code, message]);
}

export async function retryLater(sql: pg.Pool, job: ClaimedJob, code: string, message: string) {
  await finish(
    sql,
    job,
    `status='queued', failures=failures+1, next_attempt=now()+${RETRY_DELAY}, error_code=$3, error_message=$4`,
    [code, message],
  );
}

/** Give up the lease of a job Django cancelled. */
export async function release(sql: pg.Pool, job: ClaimedJob) {
  await sql.query("UPDATE nb_engine_job SET lease_token=NULL, lease_until=NULL WHERE id=$1 AND lease_token=$2", [
    job.id,
    job.token,
  ]);
  await sql.query("SELECT pg_notify('engine_job_done', $1)", [job.id]);
}

async function finish(sql: pg.Pool, job: ClaimedJob, set: string, params: unknown[]) {
  await sql.query(
    `UPDATE nb_engine_job SET ${set}, lease_token=NULL, lease_until=NULL
     WHERE id=$1 AND lease_token=$2 AND status='processing'`,
    [job.id, job.token, ...params],
  );
  await sql.query("SELECT pg_notify('engine_job_done', $1)", [job.id]);
}
