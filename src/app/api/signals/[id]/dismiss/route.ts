import { route } from "@/lib/api";
import { dismissSignal } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/dismiss — not relevant (dismiss). Returns an undo token. */
export const POST = route<{ id: string }>(async ({ db, user, params }) => svc(dismissSignal(db, user.id, signalId(params))));
