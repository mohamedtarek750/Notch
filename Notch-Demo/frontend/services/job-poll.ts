import type { Job } from "./api-types";

const FINAL = new Set(["completed", "failed", "cancelled"]);

/** Polls GET /jobs/{id} until the job is final, the signal aborts, or maxPolls is reached (then returns the last job). */
export async function pollJob(read: (id: string) => Promise<Job>, first: Job, options: { intervalMs?: number; maxPolls?: number; signal?: AbortSignal } = {}): Promise<Job> {
  const { intervalMs = 2000, maxPolls = 60, signal } = options;
  let job = first;
  for (let i = 0; i < maxPolls && !FINAL.has(job.status); i++) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    if (signal?.aborted) return job;
    job = await read(job.id);
  }
  return job;
}
