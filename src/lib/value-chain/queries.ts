import type { Db } from "@/lib/db/types";
import { safeExternalHref } from "@/lib/security/url-safety";
import { SIZING_GAPS, type Confidence, type Direction, type EstimateMethod, type Measure, type SegmentKind, type SourceType } from "./data";

export interface VcSource {
  id: string;
  estimate_id: string | null;
  title: string;
  publisher: string | null;
  url: string | null;
  published_on: string | null;
  accessed_on: string | null;
  source_type: SourceType;
  quoted_figure: string | null;
  usage_note: string | null;
  date_note: string | null;
  reliability: Confidence | null;
}

export interface VcEstimate {
  id: string;
  low_usd: number | null;
  high_usd: number | null;
  year: number | null;
  scope: string;
  method: EstimateMethod;
  confidence: Confidence;
  is_headline: boolean;
  note: string | null;
  geography: string | null;
  measure: Measure;
  sources: VcSource[];
}

export interface VcPlayer {
  id: string;
  name: string;
  role: string;
  organisation_id: string | null;
  organisation_slug: string | null;
  source_url: string | null;
  source_title: string | null;
}

export interface VcPeerMove {
  company: string;
  period: string;
  move: string;
  how: string | null;
  value_marker: string | null;
}

export interface VcSegment {
  code: string;
  name: string;
  kind: SegmentKind;
  direction: Direction;
  steps_from_core: number;
  description: string | null;
  tnq_base: string | null;
  fit: number | null;
  priority_score: number | null;
  foothold: boolean;
  notes: string | null;
  size_label: string | null;
  headline: VcEstimate | null;
  estimates: VcEstimate[];
  players: VcPlayer[];
  peer_moves: VcPeerMove[];
  sizing_gap: string | null;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const day = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** The estimate shown as a segment's size: only one a person marked as headline. Context figures never get promoted. */
export function pickHeadline(estimates: VcEstimate[]): VcEstimate | null {
  return estimates.find((e) => e.is_headline) ?? null;
}

/** All segments with accepted estimates, their sources, players and peer moves. Links are sanitised here. */
export async function getValueChain(db: Db): Promise<VcSegment[]> {
  const [segs, ests, srcs, players, moves] = await Promise.all([
    db.query<Omit<VcSegment, "headline" | "estimates" | "players" | "peer_moves" | "sizing_gap">>(
      "select code, name, kind, direction, steps_from_core, description, tnq_base, fit, priority_score, foothold, notes, size_label from value_chain_segments order by sort_order, code",
    ),
    db.query<Record<string, unknown>>(
      "select id, segment_code, low_usd, high_usd, year, scope, method, confidence, is_headline, note, geography, measure from market_size_estimates where review_status = 'accepted' order by is_headline desc, created_at",
    ),
    db.query<Record<string, unknown>>(
      "select id, estimate_id, segment_code, title, publisher, url, published_on, accessed_on, source_type, quoted_figure, usage_note, date_note, reliability from market_size_sources order by created_at",
    ),
    db.query<Record<string, unknown>>(
      "select p.id, p.segment_code, p.name, p.role, p.organisation_id, o.slug as organisation_slug, p.source_url, p.source_title from value_chain_players p left join organisations o on o.id = p.organisation_id order by p.sort_order, p.name",
    ),
    db.query<{ company: string; step: number; period: string; move: string; codes: string[]; how: string | null; value_marker: string | null }>(
      "select company, step, period, move, codes, how, value_marker from value_chain_peer_moves order by company, step",
    ),
  ]);

  const sourcesByEstimate = new Map<string, VcSource[]>();
  for (const s of srcs.rows) {
    const src: VcSource = {
      id: String(s.id),
      estimate_id: (s.estimate_id as string | null) ?? null,
      title: String(s.title),
      publisher: (s.publisher as string | null) ?? null,
      url: safeExternalHref(s.url as string | null),
      published_on: day(s.published_on),
      accessed_on: day(s.accessed_on),
      source_type: s.source_type as SourceType,
      quoted_figure: (s.quoted_figure as string | null) ?? null,
      usage_note: (s.usage_note as string | null) ?? null,
      date_note: (s.date_note as string | null) ?? null,
      reliability: (s.reliability as Confidence | null) ?? null,
    };
    if (!src.estimate_id) continue;
    sourcesByEstimate.set(src.estimate_id, [...(sourcesByEstimate.get(src.estimate_id) ?? []), src]);
  }

  const estimatesBySeg = new Map<string, VcEstimate[]>();
  for (const e of ests.rows) {
    const est: VcEstimate = {
      id: String(e.id),
      low_usd: num(e.low_usd),
      high_usd: num(e.high_usd),
      year: num(e.year),
      scope: String(e.scope),
      method: e.method as EstimateMethod,
      confidence: e.confidence as Confidence,
      is_headline: !!e.is_headline,
      note: (e.note as string | null) ?? null,
      geography: (e.geography as string | null) ?? null,
      measure: (e.measure as Measure) ?? "services_spend",
      sources: sourcesByEstimate.get(String(e.id)) ?? [],
    };
    const code = String(e.segment_code);
    estimatesBySeg.set(code, [...(estimatesBySeg.get(code) ?? []), est]);
  }

  const playersBySeg = new Map<string, VcPlayer[]>();
  for (const p of players.rows) {
    const code = String(p.segment_code);
    playersBySeg.set(code, [
      ...(playersBySeg.get(code) ?? []),
      {
        id: String(p.id),
        name: String(p.name),
        role: String(p.role),
        organisation_id: (p.organisation_id as string | null) ?? null,
        organisation_slug: (p.organisation_slug as string | null) ?? null,
        source_url: safeExternalHref(p.source_url as string | null),
        source_title: (p.source_title as string | null) ?? null,
      },
    ]);
  }

  return segs.rows.map((s) => {
    const estimates = estimatesBySeg.get(s.code) ?? [];
    return {
      ...s,
      headline: pickHeadline(estimates),
      estimates,
      players: playersBySeg.get(s.code) ?? [],
      peer_moves: moves.rows.filter((m) => m.codes.includes(s.code)).map(({ company, period, move, how, value_marker }) => ({ company, period, move, how, value_marker })),
      sizing_gap: estimates.some((e) => e.is_headline) ? null : (SIZING_GAPS[s.code] ?? "Not sized yet."),
    };
  });
}

/** Sources grouped by segment, for the Resources page and the API. */
export async function listSourcesBySegment(db: Db) {
  const chain = await getValueChain(db);
  return chain.map((s) => ({ code: s.code, name: s.name, kind: s.kind, estimates: s.estimates }));
}
