import { route } from "@/lib/api";
import { markRead } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/read — mark as read (confirmed read; archives). Returns an undo token. */
export const POST = route<{ id: string }>(async ({ db, user, params }) => svc(markRead(db, user.id, signalId(params))));
