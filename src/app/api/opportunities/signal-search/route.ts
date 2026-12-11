import { route } from "@/lib/api";
import { searchSignalsForLink } from "@/lib/intel/opportunities";

export const dynamic = "force-dynamic";

/** Text search over signals, used to link additional evidence to an opportunity. */
export const GET = route(async ({ req, db }) => ({ signals: await searchSignalsForLink(db, req.nextUrl.searchParams.get("q") ?? "") }));
