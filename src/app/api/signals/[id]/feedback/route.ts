import { z } from "zod";
import { body, route } from "@/lib/api";
import { setFeedback } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/feedback {feedback: more|less} */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { feedback } = await body(req, z.object({ feedback: z.enum(["more", "less"]) }));
  return svc(setFeedback(db, user.id, signalId(params), feedback));
});
