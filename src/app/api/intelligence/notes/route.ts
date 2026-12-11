import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { formatPmAnswer } from "@/lib/intel/queries";
import { learn } from "@/lib/feed/service";

export const dynamic = "force-dynamic";

const NoteInput = z.object({
  kind: z.enum(["hypothesis", "interpretation", "note"]).default("hypothesis"),
  content: z.string().trim().min(1).max(8000),
  signalId: z.string().uuid().nullish(),
  opportunityId: z.string().uuid().nullish(),
  /** For answers to "Questions for product managers": the question being answered. */
  question: z.string().trim().min(1).max(1000).nullish(),
});

/** Saves a user annotation (own interpretation, hypothesis, or an answer to a PM question). Private to the user. */
export const POST = route(async ({ req, db, user }) => {
  const n = await body(req, NoteInput);
  if (n.signalId && !(await db.query("select 1 from market_signals where id = $1", [n.signalId])).rows.length) throw new HttpError(404, "Signal not found");
  if (n.opportunityId && !(await db.query("select 1 from opportunities where id = $1", [n.opportunityId])).rows.length) throw new HttpError(404, "Opportunity not found");
  if (n.question) {
    const content = formatPmAnswer(n.question, n.content);
    const prefix = formatPmAnswer(n.question, "").replace(/\s+$/, "");
    const upd = await db.query<{ id: string }>(
      `update user_annotations set content = $3, updated_at = now()
        where id = (select id from user_annotations where user_id = $1 and kind = 'hypothesis' and signal_id is null and opportunity_id is null
                      and left(content, length($2)) = $2 order by updated_at desc limit 1)
        returning id`,
      [user.id, prefix, content],
    );
    if (upd.rows[0]) return { id: upd.rows[0].id, updated: true };
    const r = await db.query<{ id: string }>("insert into user_annotations(user_id, kind, content) values ($1,'hypothesis',$2) returning id", [user.id, content]);
    return { id: r.rows[0].id, updated: false };
  }
  const r = await db.query<{ id: string }>(
    "insert into user_annotations(user_id, signal_id, opportunity_id, kind, content) values ($1,$2,$3,$4,$5) returning id",
    [user.id, n.signalId ?? null, n.opportunityId ?? null, n.kind, n.content],
  );
  if (n.signalId) await learn(db, user.id, n.signalId, "annotate");
  return { id: r.rows[0].id };
});
