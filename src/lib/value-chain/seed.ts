import type { Db } from "@/lib/db/types";
import { ESTIMATES, PEER_MOVES, PEER_MOVES_SOURCE, PLAYERS, SEGMENTS } from "./data";

/**
 * Idempotent: inserts curated segments, estimates, sources, players and peer moves that are missing.
 * Rows are keyed by code or seed_key, so admin edits and agent rows are never overwritten.
 */
export async function seedValueChain(db: Db) {
  for (const [i, s] of SEGMENTS.entries()) {
    await db.query(
      `insert into value_chain_segments(code, name, kind, direction, steps_from_core, description, tnq_base, fit, priority_score, foothold, notes, size_label, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (code) do nothing`,
      [s.code, s.name, s.kind, s.direction, s.steps, s.description, s.tnqBase, s.fit, s.priority, s.foothold, s.notes, s.sizeLabel, i * 10],
    );
  }
  for (const e of ESTIMATES) {
    const ins = await db.query<{ id: string }>(
      `insert into market_size_estimates(seed_key, segment_code, low_usd, high_usd, year, scope, method, confidence, is_headline, origin, review_status, note)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'curated','accepted',$10) on conflict (seed_key) do nothing returning id`,
      [e.key, e.segment, e.low, e.high, e.year, e.scope, e.method, e.confidence, e.headline, e.note],
    );
    const id = ins.rows[0]?.id ?? (await db.query<{ id: string }>("select id from market_size_estimates where seed_key = $1", [e.key])).rows[0]?.id;
    if (!id) continue;
    for (const s of e.sources) {
      await db.query(
        `insert into market_size_sources(seed_key, estimate_id, segment_code, title, publisher, url, published_on, accessed_on, source_type, quoted_figure, usage_note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (seed_key) do nothing`,
        [s.key, id, e.segment, s.title, s.publisher, s.url, s.publishedOn, s.accessedOn, s.type, s.quoted, s.usage],
      );
    }
  }
  const order = new Map<string, number>();
  for (const p of PLAYERS) {
    const n = (order.get(p.segment) ?? 0) + 1;
    order.set(p.segment, n);
    await db.query(
      `insert into value_chain_players(seed_key, segment_code, name, organisation_id, role, source_url, source_title, sort_order)
       values ($1,$2,$3,(select id from organisations where lower(name) = lower($4) or lower($4) = any(select lower(a) from unnest(aliases) a) limit 1),$5,$6,$7,$8)
       on conflict do nothing`,
      [`${p.segment}:${p.name}`, p.segment, p.name, p.org ?? p.name, p.role, p.sourceUrl, p.sourceTitle, n],
    );
  }
  for (const m of PEER_MOVES) {
    await db.query(
      `insert into value_chain_peer_moves(seed_key, company, step, period, move, codes, how, value_marker, source_title, source_url)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,null) on conflict (seed_key) do nothing`,
      [`${m.company}:${m.step}`, m.company, m.step, m.period, m.move, m.codes, m.how, m.marker, PEER_MOVES_SOURCE],
    );
  }
}


