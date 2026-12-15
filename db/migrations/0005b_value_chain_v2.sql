-- Value chain, second pass after the PM review: geography and measure on estimates (so end-market sizes
-- are never read as services spend), date notes and reliability on sources, and a version marker so
-- corrections to the curated data reach existing databases.

alter table market_size_estimates add column if not exists geography text;
alter table market_size_estimates add column if not exists measure text not null default 'services_spend'
  check (measure in ('services_spend', 'end_market', 'company_revenue', 'imputed_cost', 'broader_market'));

alter table market_size_sources add column if not exists date_note text;
alter table market_size_sources add column if not exists reliability text
  check (reliability in ('high', 'medium', 'low'));

create table if not exists value_chain_meta (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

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
