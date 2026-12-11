-- Market Radar schema. PostgreSQL 15+ with pgvector.
-- Shared intelligence repository + user-specific state.

create extension if not exists vector;

-- ───────────────────────── Users and auth ─────────────────────────
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  password_hash text,
  role text not null default 'user' check (role in ('admin', 'user')),
  assigned_products text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  previous_visit_at timestamptz
);

create table sessions (
  id text primary key, -- sha256 of the session token; the raw token only lives in the cookie
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text
);
create index sessions_user_idx on sessions(user_id);

create table login_attempts (
  id bigserial primary key,
  email text not null,
  ip text,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index login_attempts_email_idx on login_attempts(email, created_at desc);

-- ───────────────────────── Configuration ─────────────────────────
create table app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id) on delete set null
);

create table organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  aliases text[] not null default '{}',
  org_type text not null default 'other'
    check (org_type in ('publisher', 'competitor', 'technology_provider', 'startup', 'partner', 'infrastructure', 'society', 'regulator', 'other')),
  website text,
  logo_url text,
  strategic_importance int not null default 3 check (strategic_importance between 1 and 5),
  on_watchlist boolean not null default true,
  discovered boolean not null default false,
  discovered_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

create table watchlists (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('technology', 'keyword', 'theme')),
  value text not null,
  active boolean not null default true,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create table sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('rss', 'api', 'search', 'web')),
  url text not null unique,
  homepage text,
  category text not null default 'publishing'
    check (category in ('primary', 'publishing', 'technology', 'startup', 'community', 'regulatory', 'research')),
  reliability text not null default 'medium' check (reliability in ('high', 'medium', 'low', 'community')),
  active boolean not null default true,
  discovered boolean not null default false,
  fetch_interval_minutes int not null default 360,
  last_fetched_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  consecutive_failures int not null default 0,
  etag text,
  last_modified text,
  created_at timestamptz not null default now()
);

-- ───────────────────────── Collection ─────────────────────────
create table source_documents (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references sources(id) on delete set null,
  url text not null,
  canonical_url text not null unique,
  content_hash text,
  http_status int,
  content_type text,
  title text,
  excerpt text,
  metadata jsonb not null default '{}',
  fetched_at timestamptz not null default now()
);

create table market_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  event_date timestamptz,
  organisations text[] not null default '{}',
  fingerprint text not null,
  version int not null default 1,      -- material version: bumps only on material change
  revision int not null default 1,     -- any change, including non-material
  embedding vector(1024),
  first_seen_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now()
);
create index market_events_date_idx on market_events(event_date desc);
create index market_events_orgs_idx on market_events using gin(organisations);
create index market_events_embedding_idx on market_events using hnsw (embedding vector_cosine_ops);

create table articles (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references sources(id) on delete set null,
  event_id uuid references market_events(id) on delete set null,
  url text not null,
  canonical_url text not null unique,
  title text not null,
  title_normalised text not null,
  description text not null default '',
  content_text text not null default '',
  content_hash text not null,
  author text,
  source_name text not null,
  published_at timestamptz,
  discovered_at timestamptz not null default now(),
  is_syndicated boolean not null default false,
  organisations text[] not null default '{}',
  embedding vector(1024),
  metadata jsonb not null default '{}'
);
create index articles_event_idx on articles(event_id);
create index articles_hash_idx on articles(content_hash);
create index articles_published_idx on articles(published_at desc);

create table article_thumbnails (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null unique references articles(id) on delete cascade,
  original_url text,
  resolved_url text,
  width int,
  height int,
  mime_type text,
  alt_text text not null default '',
  attribution text,
  source_url text,
  extraction_method text not null
    check (extraction_method in ('og:image', 'twitter:image', 'schema.org', 'rss-media', 'rss-enclosure', 'api', 'article-img', 'organisation', 'fallback')),
  status text not null default 'ok' check (status in ('ok', 'fallback', 'broken')),
  fallback_category text,
  last_verified_at timestamptz not null default now()
);

-- ───────────────────────── Signals ─────────────────────────
create table market_signals (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references market_events(id) on delete cascade,
  primary_article_id uuid references articles(id) on delete set null,
  original_headline text not null,
  curated_headline text,
  factual_summary text not null,
  organisation text,
  organisations text[] not null default '{}',
  industry text not null default 'scholarly_publishing',
  category text not null,
  content_type text not null default 'news'
    check (content_type in ('breaking', 'news', 'research', 'strategic', 'regulatory', 'product', 'financial', 'community', 'opinion')),
  technologies text[] not null default '{}',
  themes text[] not null default '{}',
  tnq_products text[] not null default '{}',
  value_chain_stages text[] not null default '{}',
  lenses text[] not null default '{}',
  publication_date timestamptz,
  event_date timestamptz,
  discovered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source_url text not null,
  source_name text not null,
  source_favicon text,
  source_id uuid references sources(id) on delete set null,
  thumbnail_url text,
  thumbnail_alt text,
  thumbnail_attribution text,
  thumbnail_source text,
  thumbnail_width int,
  thumbnail_height int,
  related_source_urls jsonb not null default '[]',
  supporting_evidence jsonb not null default '[]',
  -- Interpretation is kept separate from the factual summary.
  what_changed text,
  why_it_matters text,
  potential_implications text,
  interpretation_source text not null default 'none' check (interpretation_source in ('ai', 'heuristic', 'none')),
  think_further jsonb,
  relevance_score int check (relevance_score between 1 and 5),
  impact_score int check (impact_score between 1 and 5),
  novelty_score int check (novelty_score between 1 and 5),
  evidence_strength int check (evidence_strength between 1 and 5),
  urgency_score int check (urgency_score between 1 and 5),
  source_reliability text not null default 'medium',
  overall_score numeric(5,2) not null default 0,
  is_adjacent boolean not null default false,
  is_featured boolean not null default false,
  version int not null default 1,
  revision int not null default 1,
  last_material_change text,
  related_signal_ids uuid[] not null default '{}',
  related_opportunity_ids uuid[] not null default '{}',
  embedding vector(1024),
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(curated_headline, '') || ' ' || coalesce(original_headline, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(factual_summary, '') || ' ' || coalesce(organisation, '') || ' ' || coalesce(source_name, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(why_it_matters, '')), 'C')
  ) stored
);
create index market_signals_discovered_idx on market_signals(discovered_at desc, id);
create index market_signals_score_idx on market_signals(overall_score desc);
create index market_signals_category_idx on market_signals(category);
create index market_signals_org_idx on market_signals(organisation);
create index market_signals_source_idx on market_signals(source_name);
create index market_signals_pub_idx on market_signals(publication_date desc);
create index market_signals_themes_idx on market_signals using gin(themes);
create index market_signals_orgs_idx on market_signals using gin(organisations);
create index market_signals_tech_idx on market_signals using gin(technologies);
create index market_signals_stages_idx on market_signals using gin(value_chain_stages);
create index market_signals_search_idx on market_signals using gin(search);
create index market_signals_embedding_idx on market_signals using hnsw (embedding vector_cosine_ops);

create table signal_versions (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references market_signals(id) on delete cascade,
  version int not null,
  revision int not null,
  material boolean not null,
  change_summary text,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);
create index signal_versions_signal_idx on signal_versions(signal_id, revision desc);

-- ───────────────────────── Agent runs ─────────────────────────
create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  slot_key text not null unique, -- e.g. 2026-12-11:morning, used as an idempotency key
  kind text not null check (kind in ('initial', 'morning', 'evening', 'manual')),
  trigger text not null check (trigger in ('schedule', 'manual', 'cron', 'cli')),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'partial', 'failed', 'skipped')),
  attempt int not null default 1,
  scheduled_for timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  heartbeat_at timestamptz,
  lookback_from timestamptz,
  lookback_to timestamptz,
  stats jsonb not null default '{}',
  est_tokens int not null default 0,
  est_cost_usd numeric(10,4) not null default 0,
  error text,
  triggered_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index agent_runs_status_idx on agent_runs(status, created_at desc);

create table agent_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references agent_runs(id) on delete cascade,
  agent text not null,
  step text not null,
  status text not null check (status in ('ok', 'skipped', 'error')),
  subject_id uuid,
  input jsonb,
  output jsonb,
  tokens int not null default 0,
  cost_usd numeric(10,4) not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index agent_steps_run_idx on agent_steps(run_id, started_at);

create table agent_errors (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references agent_runs(id) on delete cascade,
  agent text not null,
  source_id uuid references sources(id) on delete set null,
  message text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index agent_errors_run_idx on agent_errors(run_id);

-- ───────────────────────── Intelligence ─────────────────────────
create table briefings (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references agent_runs(id) on delete set null,
  kind text not null check (kind in ('initial', 'morning', 'evening', 'manual')),
  briefing_date date not null,
  status text not null check (status in ('complete', 'partial', 'ai_not_configured', 'no_developments')),
  sources_reviewed int not null default 0,
  new_signals int not null default 0,
  updated_signals int not null default 0,
  significant_insights int not null default 0,
  executive_summary jsonb not null default '[]',
  investigations jsonb not null default '[]',
  pm_questions jsonb not null default '[]',
  signal_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index briefings_date_idx on briefings(briefing_date desc, created_at desc);

create table insights (
  id uuid primary key default gen_random_uuid(),
  briefing_id uuid references briefings(id) on delete set null,
  title text not null,
  explanation text not null,
  why_now text,
  supporting_signal_ids uuid[] not null default '{}',
  affected_customers text,
  implications text,
  framework jsonb not null default '{}',   -- the 8 insight questions
  evidence_level int not null check (evidence_level between 1 and 3),
  confidence text not null check (confidence in ('low', 'medium', 'high')),
  recommended_investigation text,
  challenge jsonb,                          -- Critic output
  status text not null default 'active' check (status in ('active', 'superseded', 'retracted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table themes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  organisations text[] not null default '{}',
  independent_developments int not null default 0,
  recent_changes text,
  commercial_implications text,
  status text not null default 'emerging' check (status in ('emerging', 'established', 'fading')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table theme_signals (
  theme_id uuid not null references themes(id) on delete cascade,
  signal_id uuid not null references market_signals(id) on delete cascade,
  relation text not null default 'supporting' check (relation in ('supporting', 'contradicting')),
  created_at timestamptz not null default now(),
  primary key (theme_id, signal_id)
);
create index theme_signals_signal_idx on theme_signals(signal_id);

create table opportunities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  customer_problem text not null,
  job_to_be_done text,
  why_now text,
  potential_customers jsonb not null default '[]',   -- [{segment, organisations[], buyer_personas[]}]
  existing_alternatives text,
  evidence_of_demand jsonb not null default '[]',    -- [{type, description, signal_id?, url?}]
  value_proposition text,
  right_to_win jsonb not null default '{"confirmed":[],"assumed":[]}',
  commercial_models text[] not null default '{}',
  commercial_potential jsonb not null default '{}',  -- {estimate?, assumptions[], calculation?, revenue_type}
  risks jsonb not null default '[]',
  assumptions jsonb not null default '[]',           -- [{statement, risk: value|usability|feasibility|viability, importance, evidence}]
  validation_plan jsonb not null default '[]',
  opportunity_type text not null default 'new_product'
    check (opportunity_type in ('new_product', 'product_extension', 'service', 'data', 'platform', 'adjacent_market', 'partnership')),
  target_customers text[] not null default '{}',
  product_relevance text[] not null default '{}',
  status text not null default 'new' check (status in ('new', 'exploring', 'validating', 'validated', 'deferred', 'rejected')),
  evidence_level int not null default 1 check (evidence_level between 1 and 4),
  scores jsonb not null default '{}',                -- dimension -> 1..5 or null (unknown)
  score numeric(5,2),
  evidence_coverage numeric(4,3) not null default 0,
  critic jsonb,
  origin text not null default 'agent' check (origin in ('agent', 'user')),
  owner_id uuid references users(id) on delete set null,
  created_by uuid references users(id) on delete set null,
  validated_by uuid references users(id) on delete set null,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index opportunities_status_idx on opportunities(status);

create table opportunity_signals (
  opportunity_id uuid not null references opportunities(id) on delete cascade,
  signal_id uuid not null references market_signals(id) on delete cascade,
  added_by uuid references users(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  primary key (opportunity_id, signal_id)
);

create table opportunity_evidence (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references opportunities(id) on delete cascade,
  kind text not null check (kind in ('customer_feedback', 'document', 'note', 'link', 'commercial')),
  title text not null,
  content text not null default '',
  url text,
  added_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table opportunity_decisions (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references opportunities(id) on delete cascade,
  decision text not null,
  rationale text not null default '',
  from_status text,
  to_status text,
  decided_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table saved_opportunities (
  user_id uuid not null references users(id) on delete cascade,
  opportunity_id uuid not null references opportunities(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

create table threats (
  id uuid primary key default gen_random_uuid(),
  briefing_id uuid references briefings(id) on delete set null,
  title text not null,
  description text not null,
  supporting_signal_ids uuid[] not null default '{}',
  potential_impact text,
  affected_business_areas text[] not null default '{}',
  evidence_level int not null default 1 check (evidence_level between 1 and 3),
  confidence text not null check (confidence in ('low', 'medium', 'high')),
  recommended_investigation text,
  status text not null default 'active' check (status in ('active', 'superseded', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────────────────── User-specific state ─────────────────────────
create table user_preferences (
  user_id uuid primary key references users(id) on delete cascade,
  archive_mode text not null default 'on_open' check (archive_mode in ('on_open', 'on_mark_read', 'on_confirm')),
  exploration_level numeric(3,2) not null default 0.5 check (exploration_level between 0 and 1),
  compact_mode boolean not null default false,
  blocked_sources text[] not null default '{}',
  notifications jsonb not null default '{"briefing":true,"material_updates":true}',
  recommendations_reset_at timestamptz,
  updated_at timestamptz not null default now()
);

create table user_interests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('organisation', 'technology', 'theme', 'product', 'category', 'source', 'stage')),
  value text not null,
  origin text not null check (origin in ('explicit', 'behavioural')),
  weight numeric(6,4) not null default 1,
  updated_at timestamptz not null default now(),
  unique (user_id, kind, value, origin)
);
create index user_interests_user_idx on user_interests(user_id);

create table user_signal_states (
  user_id uuid not null references users(id) on delete cascade,
  signal_id uuid not null references market_signals(id) on delete cascade,
  event_id uuid not null references market_events(id) on delete cascade,
  reading_status text not null default 'unread' check (reading_status in ('unread', 'opened', 'read', 'dismissed')),
  first_impression_at timestamptz,
  last_impression_at timestamptz,
  opened_at timestamptz,
  opened_url text,
  confirmed_read_at timestamptz,
  archived_at timestamptz,
  saved boolean not null default false,
  saved_at timestamptz,
  dismissed boolean not null default false,
  dismissed_at timestamptz,
  last_consumed_event_version int,
  last_consumed_signal_version int,
  feedback text check (feedback in ('more', 'less', 'not_relevant')),
  updated_at timestamptz not null default now(),
  primary key (user_id, signal_id)
);
create index user_signal_states_user_idx on user_signal_states(user_id, archived_at);
create index user_signal_states_saved_idx on user_signal_states(user_id) where saved;
create index user_signal_states_event_idx on user_signal_states(user_id, event_id);

create view saved_signals as
  select user_id, signal_id, saved_at from user_signal_states where saved;

create table user_interaction_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  signal_id uuid references market_signals(id) on delete cascade,
  opportunity_id uuid references opportunities(id) on delete cascade,
  type text not null,
  prev_state jsonb,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index user_interaction_events_user_idx on user_interaction_events(user_id, created_at desc);

create table user_annotations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  signal_id uuid references market_signals(id) on delete cascade,
  opportunity_id uuid references opportunities(id) on delete cascade,
  kind text not null default 'interpretation' check (kind in ('interpretation', 'note', 'hypothesis')),
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index user_annotations_user_idx on user_annotations(user_id, signal_id);

create table feed_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  tab text not null,
  params jsonb not null default '{}',
  ranked jsonb not null,  -- [{id, reason, bucket, score}]
  snapshot_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index feed_sessions_user_idx on feed_sessions(user_id, created_at desc);

create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
