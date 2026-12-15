import { route } from "@/lib/api";
import { getValueChain } from "@/lib/value-chain/queries";

export const dynamic = "force-dynamic";

/** Segments with accepted market size estimates, their sources, key players and peer moves. */
export const GET = route(async ({ db }) => ({ segments: await getValueChain(db) }));
