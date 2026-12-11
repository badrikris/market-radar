import type { Db, QueryResult } from "./types";
import { runMigrations } from "./migrate";

export interface DbOptions {
  url?: string;
  /** Directory for the embedded PGlite database, or "memory://" for an in-memory database. */
  pgliteDir?: string;
  migrate?: boolean;
}

export const DEFAULT_PGLITE_DIR = ".data/pglite";

/** Database options from the environment. Empty values (as in a copied .env.example) count as unset. */
export function dbOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): { url?: string; pgliteDir: string } {
  const url = env.DATABASE_URL?.trim() || undefined;
  const pgliteDir = env.PGLITE_DIR?.trim() || DEFAULT_PGLITE_DIR;
  return { url, pgliteDir };
}

/**
 * Production: DATABASE_URL (Supabase or any Postgres with pgvector) via node-postgres.
 * Local development and tests: embedded PGlite with the pgvector extension.
 */
export async function createDb(opts: DbOptions): Promise<Db> {
  const db = opts.url ? await createPgDb(opts.url) : await createPgliteDb(opts.pgliteDir ?? "memory://");
  if (opts.migrate !== false) await runMigrations(db);
  return db;
}

async function createPgDb(url: string): Promise<Db> {
  const { Pool, types } = await import("pg");
  // Return numerics as numbers (scores), bigints as numbers.
  types.setTypeParser(1700, (v: string) => parseFloat(v));
  types.setTypeParser(20, (v: string) => parseInt(v, 10));
  const ssl = /sslmode=require|supabase\.co|pooler\.supabase/.test(url) ? { rejectUnauthorized: false } : undefined;
  const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 10), ssl });
  type Client = { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> };
  const wrap = (c: Client, inTx: boolean): Db => ({
    query: async <T,>(text: string, params?: unknown[]) => (await c.query(text, params)) as QueryResult<T>,
    exec: async (sql: string) => {
      await c.query(sql);
    },
    tx: async (fn) => {
      if (inTx) return fn(wrap(c, true));
      const client = await pool.connect();
      try {
        await client.query("begin");
        const r = await fn(wrap(client, true));
        await client.query("commit");
        return r;
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    },
    close: async () => {
      if (!inTx) await pool.end();
    },
  });
  return wrap(pool, false);
}

async function createPgliteDb(dir: string): Promise<Db> {
  const { PGlite, types } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  if (dir !== "memory://") {
    const fs = await import("node:fs");
    fs.mkdirSync(dir, { recursive: true });
  }
  const pg = await PGlite.create(dir === "memory://" ? undefined : dir, {
    extensions: { vector },
    parsers: { [types.NUMERIC]: (v: string) => parseFloat(v), [types.INT8]: (v: string) => parseInt(v, 10) },
  });
  type Q = { query: <T>(t: string, p?: unknown[]) => Promise<{ rows: T[] }>; exec: (s: string) => Promise<unknown> };
  // PGlite is single-connection; serialise top-level transactions so they never interleave.
  let chain: Promise<unknown> = Promise.resolve();
  const wrap = (q: Q, inTx: boolean): Db => ({
    query: async <T,>(text: string, params?: unknown[]) => {
      const r = await q.query<T>(text, params);
      return { rows: r.rows };
    },
    exec: async (sql: string) => {
      await q.exec(sql);
    },
    tx: async (fn) => {
      if (inTx) return fn(wrap(q, true));
      const run = chain.then(() => pg.transaction((t) => fn(wrap(t as unknown as Q, true))));
      chain = run.catch(() => undefined);
      return run as never;
    },
    close: async () => {
      if (!inTx) await pg.close();
    },
  });
  return wrap(pg as unknown as Q, false);
}
