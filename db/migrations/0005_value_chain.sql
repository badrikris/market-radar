-- STM value chain: segments (from the TNQ Adjacency Matrix), market size estimates, the sources behind
-- each estimate, and key players per segment. Curated rows come from src/lib/value-chain/data.ts via
-- seedValueChain (idempotent, keyed by seed_key). Agent-proposed estimates wait for a person to accept them.

create table value_chain_segments (
  code text primary key,
  name text not null,
  kind text not null check (kind in ('value_chain', 'adjacency')),
  direction text not null check (direction in ('core', 'upstream', 'downstream', 'adjacent_publishing', 'new_industry')),
  steps_from_core int not null default 0,
  description text,
  tnq_base text,
  fit int check (fit between 1 and 3),
  priority_score int,
  foothold boolean not null default false,
  notes text,
  size_label text,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

create table market_size_estimates (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  segment_code text not null references value_chain_segments(code) on delete cascade,
  low_usd numeric,
  high_usd numeric,
  currency text not null default 'USD',
  year int,
  scope text not null,
  method text not null check (method in ('report_est', 'our_est', 'top_down', 'bottom_up', 'academic', 'filing')),
  confidence text not null default 'medium' check (confidence in ('low', 'medium', 'high')),
  is_headline boolean not null default false,
  origin text not null default 'curated' check (origin in ('curated', 'agent', 'person')),
  review_status text not null default 'accepted' check (review_status in ('accepted', 'proposed', 'rejected')),
  note text,
  created_at timestamptz not null default now(),
  check (low_usd is null or high_usd is null or low_usd <= high_usd)
);
create index market_size_estimates_segment on market_size_estimates(segment_code);

create table market_size_sources (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  estimate_id uuid references market_size_estimates(id) on delete cascade,
  segment_code text not null references value_chain_segments(code) on delete cascade,
  title text not null,
  publisher text,
  url text,
  published_on date,
  accessed_on date,
  source_type text not null check (source_type in ('market_report', 'annual_report', 'academic_study', 'press', 'company_filing', 'internal_estimate', 'industry_body', 'company_website')),
  quoted_figure text,
  usage_note text,
  created_at timestamptz not null default now()
);
create index market_size_sources_segment on market_size_sources(segment_code);
create index market_size_sources_estimate on market_size_sources(estimate_id);

create table value_chain_players (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  segment_code text not null references value_chain_segments(code) on delete cascade,
  name text not null,
  organisation_id uuid references organisations(id) on delete set null,
  role text not null,
  source_url text,
  source_title text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (segment_code, name)
);
create index value_chain_players_segment on value_chain_players(segment_code);


-- Peer moves across the adjacency codes (Peer Paths sheet of the TNQ Adjacency Matrix).
create table value_chain_peer_moves (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  company text not null,
  step int not null default 0,
  period text not null,
  move text not null,
  codes text[] not null default '{}',
  how text,
  value_marker text,
  source_title text,
  source_url text
);

-- Supabase defence in depth (same pattern as 0002): deny PostgREST access to anon/authenticated.
do $$
declare t record;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    for t in select tablename from pg_tables where schemaname = 'public' loop
      execute format('alter table public.%I enable row level security', t.tablename);
      execute format('revoke all on public.%I from anon, authenticated', t.tablename);
    end loop;
  end if;
end $$;
