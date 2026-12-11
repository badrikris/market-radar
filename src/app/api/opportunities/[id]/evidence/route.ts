import { z } from "zod";
import { body, route } from "@/lib/api";
import { addEvidence, EVIDENCE_KINDS } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

const EvidenceInput = z.object({
  kind: z.enum(EVIDENCE_KINDS),
  title: z.string().trim().min(1).max(300),
  content: z.string().max(8000).optional(),
  url: z.string().max(2000).nullish(),
});

/** Adds a note, customer feedback, commercial evidence, document reference or link (URL validated). */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const input = await body(req, EvidenceInput);
  const id = await guard(() => addEvidence(db, user, assertUuid(params.id), input));
  return { id };
});
