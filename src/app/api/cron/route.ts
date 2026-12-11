import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { schedulerTick } from "@/lib/pipeline/scheduler";
import { bearerMatches } from "@/lib/admin/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

/**
 * Scheduler tick for external schedulers (Vercel Cron, Supabase pg_cron + pg_net, GitHub Actions, any
 * HTTP cron). Call every 5-15 minutes with `Authorization: Bearer $CRON_SECRET`. Idempotent: slot
 * claiming and the pipeline lease lock mean overlapping calls never start duplicate runs.
 */
async function handler(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Cron is not configured (CRON_SECRET is not set)" }, { status: 503 });
  if (!bearerMatches(req.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const out = await schedulerTick(await getDb());
    return NextResponse.json(out);
  } catch (e) {
    console.error("[cron]", e);
    return NextResponse.json({ error: "Scheduler tick failed" }, { status: 500 });
  }
}

export const GET = handler;
export const POST = handler;
