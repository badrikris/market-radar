-- Agent 8 (Evaluator): audits of intelligence validity, TNQ relevance and feed quality.
-- Findings are records about content; the evaluator never silently rewrites content.

create table if not exists eval_runs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references agent_runs(id) on delete set null,
  briefing_id uuid references briefings(id) on delete set null,
  kind text not null check (kind in ('pipeline', 'manual')),
  status text not null default 'running' check (status in ('running', 'succeeded', 'partial', 'failed')),
  summary jsonb not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  created_by uuid references users(id) on delete set null
);
create index if not exists eval_runs_created_idx on eval_runs(created_at desc);
create index if not exists eval_runs_run_idx on eval_runs(run_id);

create table if not exists eval_findings (
  id uuid primary key default gen_random_uuid(),
  eval_run_id uuid not null references eval_runs(id) on delete cascade,
  subject_type text not null check (subject_type in ('insight', 'opportunity', 'threat', 'signal', 'feed')),
  subject_id uuid,
  check_name text not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  score numeric(5,2),
  message text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists eval_findings_run_idx on eval_findings(eval_run_id, severity);
create index if not exists eval_findings_subject_idx on eval_findings(subject_type, subject_id);
create index if not exists eval_findings_check_idx on eval_findings(check_name);

-- Supabase defence in depth (same pattern as 0002): deny PostgREST access to anon/authenticated.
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
