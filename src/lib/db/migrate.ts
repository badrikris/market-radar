import fs from "node:fs";
import path from "node:path";
import type { Db } from "./types";

function migrationsDir(): string {
  const candidates = [path.join(process.cwd(), "db", "migrations"), path.join(__dirname, "../../../db/migrations")];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("Migrations directory not found");
}

/** Applies pending SQL migrations in filename order. Safe to call on every start. */
export async function runMigrations(db: Db): Promise<string[]> {
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
  const dir = migrationsDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    await db.tx(async (tx) => {
      await tx.exec(sql);
      await tx.query("insert into schema_migrations(name) values ($1)", [f]);
    });
    applied.push(f);
  }
  return applied;
}

