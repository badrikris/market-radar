import type { Db } from "@/lib/db/types";
import { getSetting } from "@/lib/repo/settings";
import { nextSlot } from "@/lib/pipeline/scheduler";
import { resolveAi } from "@/lib/ai/gateway";
import { resolveSearch } from "@/lib/search/providers";
import { unreadCount } from "@/lib/feed/service";

export interface AppStatus {
  lastSuccessAt: string | null;
  current: { id: string; status: string; kind: string; startedAt: string | null } | null;
  lastRun: { id: string; status: string; kind: string; finishedAt: string | null; error: string | null } | null;
  nextRunAt: string | null;
  timezone: string;
  unread: number;
  ai: { configured: boolean; provider: string; missing: string[]; semanticEmbeddings: boolean };
  search: { configured: boolean; provider: string; missing: string[] };
  database: "postgres" | "embedded";
}

/** Status for the global header: never includes secrets, only whether they are present. */
export async function getAppStatus(db: Db, userId: string): Promise<AppStatus> {
  const [schedule, ai, search] = await Promise.all([getSetting(db, "schedule"), getSetting(db, "ai"), getSetting(db, "search")]);
  const last = (await db.query<{ finished_at: string }>("select finished_at from agent_runs where status in ('succeeded','partial') order by finished_at desc nulls last limit 1")).rows[0];
  const current = (await db.query<{ id: string; status: string; kind: string; started_at: string | null }>("select id, status, kind, started_at from agent_runs where status in ('running','queued') and heartbeat_at > now() - interval '15 minutes' order by created_at desc limit 1")).rows[0];
  const lastRun = (await db.query<{ id: string; status: string; kind: string; finished_at: string | null; error: string | null }>("select id, status, kind, finished_at, error from agent_runs where status not in ('running','queued') order by created_at desc limit 1")).rows[0];
  const aiR = resolveAi(ai).status;
  const sR = resolveSearch(search.provider);
  return {
    lastSuccessAt: last?.finished_at ? new Date(last.finished_at).toISOString() : null,
    current: current ? { id: current.id, status: current.status, kind: current.kind, startedAt: current.started_at } : null,
    lastRun: lastRun ? { id: lastRun.id, status: lastRun.status, kind: lastRun.kind, finishedAt: lastRun.finished_at, error: lastRun.error } : null,
    nextRunAt: nextSlot(new Date(), schedule)?.scheduledFor.toISOString() ?? null,
    timezone: schedule.timezone,
    unread: await unreadCount(db, userId),
    ai: { configured: aiR.configured, provider: aiR.provider, missing: aiR.missing, semanticEmbeddings: aiR.semanticEmbeddings },
    search: { configured: !!sR.search, provider: search.provider, missing: sR.missing },
    database: process.env.DATABASE_URL?.trim() ? "postgres" : "embedded",
  };
}
