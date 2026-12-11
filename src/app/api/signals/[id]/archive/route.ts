import { route } from "@/lib/api";
import { archiveSignal } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/archive — archive explicitly. Returns an undo token. */
export const POST = route<{ id: string }>(async ({ db, user, params }) => svc(archiveSignal(db, user.id, signalId(params))));
