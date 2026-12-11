import type { Db } from "@/lib/db/types";

/** Inserts one event + signal directly (no pipeline). Optional low-dimensional embedding is zero-padded to 1024. */
export async function seedSignal(db: Db, o: { headline: string; url: string; orgs?: string[]; themes?: string[]; category?: string; daysAgo?: number; score?: number; embedding?: number[] }) {
  const when = new Date(Date.now() - (o.daysAgo ?? 1) * 86_400_000).toISOString();
  const e = await db.query<{ id: string }>("insert into market_events(title, fingerprint, event_date, organisations) values ($1,$2,$3,$4) returning id", [o.headline, o.url, when, o.orgs ?? []]);
  const emb = o.embedding ? `[${[...o.embedding, ...new Array(1024 - o.embedding.length).fill(0)].join(",")}]` : null;
  const s = await db.query<{ id: string }>(
    `insert into market_signals(event_id, original_headline, factual_summary, organisations, organisation, category, themes, publication_date, event_date, discovered_at,
       source_url, source_name, overall_score, embedding)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$8,$8,$9,$10,$11,$12::vector) returning id`,
    [e.rows[0].id, o.headline, `${o.headline}. Facts only.`, o.orgs ?? [], o.orgs?.[0] ?? null, o.category ?? "product", o.themes ?? [], when, o.url, new URL(o.url).hostname, o.score ?? 60, emb],
  );
  return s.rows[0].id;
}

