export interface QueryResult<T> {
  rows: T[];
}

/** Minimal database interface implemented by node-postgres (production) and PGlite (tests/local). */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Executes a multi-statement SQL script without parameters. */
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
