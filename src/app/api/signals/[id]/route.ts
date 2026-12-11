import { HttpError, route } from "@/lib/api";
import { getCard } from "@/lib/feed/service";
import { safeCard, signalId } from "../../feed/_shared";
import { safeExternalHref } from "@/lib/security/url-safety";

export const dynamic = "force-dynamic";

/** GET /api/signals/[id] — card with this user's annotations, version history and linked opportunities. */
export const GET = route<{ id: string }>(async ({ db, user, params }) => {
  const id = signalId(params);
  const card = await getCard(db, user.id, id);
  if (!card) throw new HttpError(404, "Signal not found");
  const [annotations, versions, opportunities, articles] = await Promise.all([
    db.query<{ id: string; kind: string; content: string; created_at: string }>(
      "select id, kind, content, created_at from user_annotations where user_id = $1 and signal_id = $2 order by created_at desc limit 50", [user.id, id]),
    db.query<{ version: number; revision: number; material: boolean; change_summary: string | null; created_at: string }>(
      "select version, revision, material, change_summary, created_at from signal_versions where signal_id = $1 order by revision desc limit 20", [id]),
    db.query<{ id: string; name: string; status: string; evidence_level: number }>(
      `select o.id, o.name, o.status, o.evidence_level from opportunities o
        where o.id = any($2::uuid[]) or exists (select 1 from opportunity_signals os where os.opportunity_id = o.id and os.signal_id = $1)
        order by o.updated_at desc limit 10`, [id, card.relatedOpportunityIds]),
    db.query<{ url: string; source_name: string; published_at: string | null; is_syndicated: boolean }>(
      `select a.url, a.source_name, a.published_at, a.is_syndicated from articles a where a.event_id = $1 order by a.is_syndicated, a.published_at nulls last limit 20`, [card.eventId]),
  ]);
  return {
    card: safeCard(card), annotations: annotations.rows, versions: versions.rows, opportunities: opportunities.rows,
    articles: articles.rows.map((a) => ({ ...a, url: safeExternalHref(a.url) })).filter((a) => a.url),
  };
});
