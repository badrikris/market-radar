import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { learn } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

const Input = z.object({ content: z.string().trim().min(1).max(5000), kind: z.enum(["interpretation", "note", "hypothesis"]).default("interpretation") });

/** POST /api/signals/[id]/annotations {content, kind} — the user's own interpretation, notes or hypotheses. Private to the user. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const id = signalId(params);
  const a = await body(req, Input);
  const exists = (await db.query("select 1 from market_signals where id = $1", [id])).rows.length;
  if (!exists) throw new HttpError(404, "Signal not found");
  const r = await db.query<{ id: string; kind: string; content: string; created_at: string }>(
    "insert into user_annotations(user_id, signal_id, kind, content) values ($1,$2,$3,$4) returning id, kind, content, created_at", [user.id, id, a.kind, a.content]);
  await svc(learn(db, user.id, id, "annotate"));
  return { annotation: r.rows[0] };
});
