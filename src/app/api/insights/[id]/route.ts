import { HttpError, route } from "@/lib/api";
import { loadSignalRefs, plain } from "@/lib/intel/queries";
import { assertUuid } from "../../opportunities/_shared";

export const dynamic = "force-dynamic";

/** One insight with its Critic challenge and supporting signals. */
export const GET = route<{ id: string }>(async ({ db, params }) => {
  const id = assertUuid(params.id);
  const i = (await db.query<{ supporting_signal_ids: string[] }>("select * from insights where id = $1", [id])).rows[0];
  if (!i) throw new HttpError(404, "Insight not found");
  return { insight: plain(i), signals: Object.values(await loadSignalRefs(db, i.supporting_signal_ids)) };
});
