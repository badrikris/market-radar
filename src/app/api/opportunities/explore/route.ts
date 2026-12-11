import { z } from "zod";
import { body, HttpError, route } from "@/lib/api";
import { emptyBrief, exploreSignal } from "@/lib/intel/explore";
import { trackInteraction } from "@/lib/feed/service";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** On-demand exploration of one signal. Never creates an opportunity: it returns a draft for the user. */
export const POST = route(async ({ req, db, user }) => {
  const { signalId } = await body(req, z.object({ signalId: z.string().uuid() }));
  const r = await exploreSignal(db, signalId);
  if (!r) throw new HttpError(404, "Signal not found");
  await trackInteraction(db, user.id, signalId, "explore_opportunity");
  return { ...r, template: emptyBrief(signalId) };
});
