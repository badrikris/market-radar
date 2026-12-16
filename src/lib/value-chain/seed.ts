import type { Db } from "@/lib/db/types";
import { ESTIMATES, PEER_MOVES, PEER_MOVES_SOURCE, PLAYERS, RELIABILITY_BY_TYPE, SEGMENTS, VALUE_CHAIN_DATA_VERSION } from "./data";

const VERSION_KEY = "curated_data_version";

export async function valueChainDataVersion(db: Db): Promise<number> {
  const r = await db.query<{ value: string }>("select value from value_chain_meta where key = $1", [VERSION_KEY]);
  return r.rows[0] ? Number(r.rows[0].value) : 0;
}

/**
 * Loads the curated value chain from data.ts. Runs only when the stored version is older than
 * VALUE_CHAIN_DATA_VERSION (or force is set), so corrections reach existing databases.
 * Curated rows (origin 'curated' or a seed_key) are updated or removed to match data.ts;
 * rows added by people or agents (no seed_key, origin 'person' or 'agent') are never touched.
 */
export async function seedValueChain(db: Db, opts: { force?: boolean } = {}): Promise<{ applied: boolean; version: number }> {
  if (!opts.force && (await valueChainDataVersion(db)) >= VALUE_CHAIN_DATA_VERSION) return { applied: false, version: VALUE_CHAIN_DATA_VERSION };

  await db.tx(async (t) => {
    for (const [i, s] of SEGMENTS.entries()) {
      await t.query(
        `insert into value_chain_segments(code, name, kind, direction, steps_from_core, description, tnq_base, fit, priority_score, foothold, notes, size_label, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         on conflict (code) do update set name = excluded.name, kind = excluded.kind, direction = excluded.direction, steps_from_core = excluded.steps_from_core,
           description = excluded.description, tnq_base = excluded.tnq_base, fit = excluded.fit, priority_score = excluded.priority_score, foothold = excluded.foothold,
           notes = excluded.notes, size_label = excluded.size_label, sort_order = excluded.sort_order, updated_at = now()`,
        [s.code, s.name, s.kind, s.direction, s.steps, s.description, s.tnqBase, s.fit, s.priority, s.foothold, s.notes, s.sizeLabel, i * 10],
      );
    }

    // Remove curated rows that are no longer in data.ts (sources cascade with their estimate).
    const estKeys = ESTIMATES.map((e) => e.key);
    const srcKeys = ESTIMATES.flatMap((e) => e.sources.map((s) => s.key));
    const playerKeys = PLAYERS.map((p) => `${p.segment}:${p.name}`);
    const moveKeys = PEER_MOVES.map((m) => `${m.company}:${m.step}`);
    await t.query("delete from market_size_estimates where origin = 'curated' and seed_key is not null and not (seed_key = any($1::text[]))", [estKeys]);
    await t.query("delete from market_size_sources where seed_key is not null and not (seed_key = any($1::text[]))", [srcKeys]);
    await t.query("delete from value_chain_players where seed_key is not null and not (seed_key = any($1::text[]))", [playerKeys]);
    await t.query("delete from value_chain_peer_moves where seed_key is not null and not (seed_key = any($1::text[]))", [moveKeys]);

    for (const e of ESTIMATES) {
      const r = await t.query<{ id: string }>(
        `insert into market_size_estimates(seed_key, segment_code, low_usd, high_usd, year, scope, method, confidence, is_headline, origin, review_status, note, geography, measure)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'curated','accepted',$10,$11,$12)
         on conflict (seed_key) do update set segment_code = excluded.segment_code, low_usd = excluded.low_usd, high_usd = excluded.high_usd, year = excluded.year,
           scope = excluded.scope, method = excluded.method, confidence = excluded.confidence, is_headline = excluded.is_headline, note = excluded.note,
           geography = excluded.geography, measure = excluded.measure
         where market_size_estimates.origin = 'curated'
         returning id`,
        [e.key, e.segment, e.low, e.high, e.year, e.scope, e.method, e.confidence, e.headline, e.note, e.geography, e.measure],
      );
      const id = r.rows[0]?.id;
      if (!id) continue; // a person took this row over; leave it and its sources alone
      for (const s of e.sources) {
        await t.query(
          `insert into market_size_sources(seed_key, estimate_id, segment_code, title, publisher, url, published_on, accessed_on, source_type, quoted_figure, usage_note, date_note, reliability)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           on conflict (seed_key) do update set estimate_id = excluded.estimate_id, segment_code = excluded.segment_code, title = excluded.title, publisher = excluded.publisher,
             url = excluded.url, published_on = excluded.published_on, accessed_on = excluded.accessed_on, source_type = excluded.source_type,
             quoted_figure = excluded.quoted_figure, usage_note = excluded.usage_note, date_note = excluded.date_note, reliability = excluded.reliability`,
          [s.key, id, e.segment, s.title, s.publisher, s.url, s.publishedOn, s.accessedOn, s.type, s.quoted, s.usage, s.dateNote ?? null, RELIABILITY_BY_TYPE[s.type]],
        );
      }
    }

    const order = new Map<string, number>();
    for (const p of PLAYERS) {
      const n = (order.get(p.segment) ?? 0) + 1;
      order.set(p.segment, n);
      // A player row added by a person under the same name keeps its place; the curated one is skipped.
      await t.query(
        `insert into value_chain_players(seed_key, segment_code, name, organisation_id, role, source_url, source_title, sort_order)
         select $1,$2,$3,(select id from organisations where lower(name) = lower($4) or lower($4) = any(select lower(a) from unnest(aliases) a) limit 1),$5,$6,$7,$8
         where not exists (select 1 from value_chain_players where segment_code = $2 and name = $3 and seed_key is distinct from $1)
         on conflict (seed_key) do update set name = excluded.name, organisation_id = excluded.organisation_id, role = excluded.role,
           source_url = excluded.source_url, source_title = excluded.source_title, sort_order = excluded.sort_order`,
        [`${p.segment}:${p.name}`, p.segment, p.name, p.org ?? p.name, p.role, p.sourceUrl, p.sourceTitle, n],
      );
    }

    for (const m of PEER_MOVES) {
      await t.query(
        `insert into value_chain_peer_moves(seed_key, company, step, period, move, codes, how, value_marker, source_title, source_url)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,null)
         on conflict (seed_key) do update set company = excluded.company, step = excluded.step, period = excluded.period, move = excluded.move,
           codes = excluded.codes, how = excluded.how, value_marker = excluded.value_marker, source_title = excluded.source_title`,
        [`${m.company}:${m.step}`, m.company, m.step, m.period, m.move, m.codes, m.how, m.marker, PEER_MOVES_SOURCE],
      );
    }

    await t.query(
      "insert into value_chain_meta(key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()",
      [VERSION_KEY, String(VALUE_CHAIN_DATA_VERSION)],
    );
  });
  return { applied: true, version: VALUE_CHAIN_DATA_VERSION };
}

/**
 * Deterministic, no-AI refresh for the "Value chain" Run now piece: re-applies curated data.ts
 * (forced, so it also repairs drift) and returns counts for the run step output.
 */
export async function runValueChainPiece(db: Db) {
  const r = await seedValueChain(db, { force: true });
  const n = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n;
  return {
    dataVersion: r.version,
    segments: await n("value_chain_segments"),
    estimates: await n("market_size_estimates"),
    sources: await n("market_size_sources"),
    players: await n("value_chain_players"),
  };
}
