import "server-only";
import { createDb } from "./factory";
import type { Db } from "./types";

const globalForDb = globalThis as unknown as { __marketRadarDb?: Promise<Db> };

/** Returns the process-wide database connection. */
export function getDb(): Promise<Db> {
  if (!globalForDb.__marketRadarDb) {
    globalForDb.__marketRadarDb = createDb({ url: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR ?? ".data/pglite" });
  }
  return globalForDb.__marketRadarDb;
}
