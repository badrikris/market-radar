import { route } from "@/lib/api";
import { billingOverview } from "@/lib/admin/billing";

export const dynamic = "force-dynamic";

/** Cost per run, daily and monthly totals, and the limits and prices behind them. Administrators only. */
export const GET = route(async ({ db }) => billingOverview(db), { admin: true });
