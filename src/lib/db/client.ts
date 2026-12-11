import "server-only";
import { createDb, dbOptionsFromEnv } from "./factory";
import type { Db } from "./types";

const globalForDb = globalThis as unknown as { __marketRadarDb?: Promise<Db> };

/** Returns the process-wide database connection. */
export function getDb(): Promise<Db> {
  if (!globalForDb.__marketRadarDb) {
    globalForDb.__marketRadarDb = createDb(dbOptionsFromEnv());
  }
  return globalForDb.__marketRadarDb;
}
