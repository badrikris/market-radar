-- Defence in depth for Supabase deployments.
-- Market Radar talks to Postgres from the server only (service connection string).
-- Supabase exposes tables through PostgREST to the `anon` and `authenticated` roles;
-- enabling RLS without policies denies all access through that API.
-- On a plain Postgres server (no anon role) this migration is a no-op.
do $$
declare t record;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    for t in select tablename from pg_tables where schemaname = 'public' loop
      execute format('alter table public.%I enable row level security', t.tablename);
      execute format('revoke all on public.%I from anon, authenticated', t.tablename);
    end loop;
    revoke all on public.saved_signals from anon, authenticated;
  end if;
end $$;
