// Let the engine stop querying the database while the site is idle, so a scale-to-zero database
// (the hosted Neon test database) can suspend. Mirrors apps/core/wake.py; both settings are off by
// default and the engine then polls and LISTENs exactly as before.
//   NOTCH_WAKE_FILE           a file shared by the processes of one container; touching it wakes workers
//   NOTCH_IDLE_AFTER_SECONDS  after this long with no wake signal, no work and nothing pending, check only
//                             the wake file (no database query) until it changes
import { mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const wakeFile = (): string => process.env.NOTCH_WAKE_FILE ?? "";

export function idleAfterMs(): number {
  const seconds = Number(process.env.NOTCH_IDLE_AFTER_SECONDS ?? 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

export const idleEnabled = (): boolean => Boolean(wakeFile()) && idleAfterMs() > 0;

export function wakeStamp(): number {
  const file = wakeFile();
  if (!file) return 0;
  try {
    // Whole milliseconds: the float read back after utimes can differ from the value written by a hair.
    return Math.round(statSync(file).mtimeMs);
  } catch {
    return 0;
  }
}

/** Wake every worker that shares the wake file. Never throws. */
export function signalWake(): void {
  const file = wakeFile();
  if (!file) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    const previous = wakeStamp();
    if (!previous) writeFileSync(file, "");
    // Always move the time forward, so two signals in the same millisecond still read as a change.
    const next = new Date(Math.max(Date.now(), previous + 1));
    utimesSync(file, next, next);
  } catch {
    // A missing wake signal only delays work until the next request; never fail a job for it.
  }
}

type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/** When a worker lane may stop querying. `pending` is asked once before the lane goes idle. */
export class Idle {
  seen = wakeStamp();
  activeAt: number;
  constructor(
    private pending: () => Promise<boolean> = async () => false,
    private onIdle: () => void = () => {},
    private clock: Clock = realClock,
  ) {
    this.activeAt = clock.now();
  }

  note(worked: boolean): void {
    if (worked) this.activeAt = this.clock.now();
  }

  woken(): boolean {
    const current = wakeStamp();
    const changed = current !== this.seen;
    this.seen = current;
    if (changed) this.activeAt = this.clock.now();
    return changed;
  }

  quiet(): boolean {
    return this.clock.now() - this.activeAt >= idleAfterMs();
  }

  /** Wait `intervalMs` while active (a wake signal cuts it short); when idle and nothing is pending,
   * wait until the wake file changes. */
  async nap(intervalMs: number): Promise<void> {
    let waited = 0;
    for (;;) {
      const step = Math.min(1000, intervalMs);
      await this.clock.sleep(step);
      waited += step;
      if (this.woken()) return;
      if (waited < intervalMs) continue;
      if (!this.quiet()) return;
      let busy = true;
      try {
        busy = await this.pending();
      } catch {
        busy = true;
      }
      if (busy) {
        this.activeAt = this.clock.now();
        return;
      }
      break;
    }
    this.onIdle();
    this.seen = wakeStamp(); // a signal this lane sent itself must not wake it again
    while (!this.woken()) await this.clock.sleep(1000);
  }
}
