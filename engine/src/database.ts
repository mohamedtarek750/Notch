import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

type Tx = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };

const bankInputs = new AsyncLocalStorage<{ tenant: string; course: string; settings: unknown; evidence: Set<string> }>();

// Use the confirmed job inputs for the reference bank queries. Evidence is
// still subject to the reference's current scope, approval and rights checks.
export function withBankInputs<T>(tenant: string, course: string, settings: unknown, evidenceIds: string[], run: () => Promise<T>) {
  return bankInputs.run({ tenant, course, settings, evidence: new Set(evidenceIds) }, run);
}

/**
 * Give the reference `db` module (reference/tilwa/src/server/db.ts) this process's pool. Its own
 * driver always demands verified TLS (Neon); the engine connects with ENGINE_DATABASE_URL as the
 * `notch_engine` role, whose TLS settings come from the URL. The reference reads the driver from
 * `globalThis.__tilwaDriver` and creates its own only when none is set.
 */
export function installDatabase(url: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  // An idle client can be dropped by the server (a suspending database does this); without a
  // handler the pool's "error" event would stop the process.
  pool.on("error", (error) => console.error("engine database pool error:", error?.name ?? "error"));
  const run = (client: pg.Pool | pg.PoolClient): Tx => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const bank = bankInputs.getStore();
      if (bank && params[0] === bank.tenant && params[1] === bank.course) {
        if (params[2] === "qb-settings" && sql === "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 AND kind='qb_settings'") {
          return { rows: [{ data: bank.settings } as T] };
        }
        if (Array.isArray(params[2]) && sql.startsWith("SELECT c.id,c.version_id,c.page,c.section,c.text_content") &&
            sql.includes("AND c.id=ANY($3::text[]) AND c.status='approved'")) {
          params = [params[0], params[1], params[2].filter((id) => bank.evidence.has(id)), ...params.slice(3)];
        }
      }
      return { rows: (await client.query(sql, params)).rows as T[] };
    },
  });
  const driver = {
    ...run(pool),
    async transaction<T>(fn: (tx: Tx) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(run(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  (globalThis as { __tilwaDriver?: Promise<unknown> }).__tilwaDriver = Promise.resolve(driver);
  return pool;
}
