-- Run billing and live progress.
-- agent_usage: one row per metered call (AI generation or web search) with the token counts the provider reported.
-- agent_events: a short, append-only progress log written while a run is in flight (polled by the admin view).
-- agent_runs gains live progress fields and the search cost, so cost per run and liveness are visible during a run.

alter table agent_runs add column if not exists current_stage text;
alter table agent_runs add column if not exists progress jsonb not null default '{}';
alter table agent_runs add column if not exists runner text;
alter table agent_runs add column if not exists runner_url text;
alter table agent_runs add column if not exists search_calls int;
alter table agent_runs add column if not exists search_cost_usd numeric(12,6);
alter table agent_runs alter column est_cost_usd type numeric(12,6);

create table if not exists agent_usage (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references agent_runs(id) on delete cascade,
  kind text not null check (kind in ('ai', 'search')),
  provider text not null,
  model text,
  task text,
  agent text,
  step text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  calls int not null default 1,
  cost_usd numeric(12,6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists agent_usage_run_idx on agent_usage(run_id);
create index if not exists agent_usage_created_idx on agent_usage(created_at);

create table if not exists agent_events (
  id bigserial primary key,
  run_id uuid not null references agent_runs(id) on delete cascade,
  level text not null check (level in ('info', 'warn', 'error')),
  stage text not null,
  message text not null,
  data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists agent_events_run_idx on agent_events(run_id, id);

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
