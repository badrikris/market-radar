import { route } from "@/lib/api";
import { restoreSignal } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/restore — restore to the unread feed. Returns an undo token. */
export const POST = route<{ id: string }>(async ({ db, user, params }) => svc(restoreSignal(db, user.id, signalId(params))));
