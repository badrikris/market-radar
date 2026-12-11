import { z } from "zod";
import { body, route } from "@/lib/api";
import { listOpportunities } from "@/lib/intel/queries";
import { createUserOpportunity } from "@/lib/intel/opportunities";
import { OpportunityBrief } from "@/lib/pipeline/schemas";
import { guard } from "./_shared";

export const dynamic = "force-dynamic";

/** Opportunities (light list, with the user's saved flag). */
export const GET = route(async ({ db, user }) => ({ opportunities: await listOpportunities(db, user.id) }));

const CreateInput = z.object({
  draft: OpportunityBrief,
  signalIds: z.array(z.string().uuid()).min(1).max(20),
});

/** Creates a user-originated opportunity from an explore draft or a manually completed template. */
export const POST = route(async ({ req, db, user }) => {
  const input = await body(req, CreateInput);
  const id = await guard(() => createUserOpportunity(db, user, input.draft, input.signalIds));
  return { id };
});
