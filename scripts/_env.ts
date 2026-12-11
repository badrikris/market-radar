import fs from "node:fs";
import path from "node:path";
import { createDb } from "@/lib/db/factory";
import type { Db } from "@/lib/db/types";

/** Loads .env.local / .env (without overriding real environment variables). Scripts run outside Next.js. */
export function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(process.cwd(), f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

/** Same connection rules as the web app (src/lib/db/client.ts). */
export function openDb(opts: { migrate?: boolean } = {}): Promise<Db> {
  loadEnv();
  return createDb({ url: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR ?? ".data/pglite", migrate: opts.migrate ?? false });
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "true";
}

export function describeDb() {
  return process.env.DATABASE_URL ? "Postgres (DATABASE_URL)" : `embedded PGlite at ${process.env.PGLITE_DIR ?? ".data/pglite"}`;
}
