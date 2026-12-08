-- Alerts feed shown in the dashboard (and later morning briefs / outbound delivery).
-- dedup_key stops one condition from alerting repeatedly inside its cooldown bucket.
create table public.alerts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('gap', 'shock', 'risk', 'brief')),
  severity text not null check (severity in ('info', 'notice', 'warning')),
  mint text references public.watchlist (mint) on delete cascade,
  symbol text,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  dedup_key text not null unique,
  created_at timestamptz not null default now()
);

create index alerts_created on public.alerts (created_at desc);

-- Server-only table: RLS on with no policies.
alter table public.alerts enable row level security;
