-- Password reset by email.
-- id is the sha256 of the reset token; the raw token only travels in the emailed link.
create table if not exists password_resets (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists password_resets_user_idx on password_resets(user_id, created_at);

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
