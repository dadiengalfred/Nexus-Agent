-- Nexus core: watchlist, market observations, detected events and agent investigations.
-- All tables are server-only: RLS is enabled with no policies, so the browser's publishable key
-- can read nothing. The API and worker connect with DATABASE_URL.

create table public.watchlist (
  mint text primary key,
  symbol text not null,
  name text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.market_observations (
  id bigint generated always as identity primary key,
  mint text not null references public.watchlist (mint) on delete cascade,
  price_usd numeric,
  liquidity_usd numeric,
  volume_24h_usd numeric,
  market_cap_usd numeric,
  fdv_usd numeric,
  source text not null,
  endpoint text not null,
  fetched_at timestamptz not null,
  is_fixture boolean not null default false
);

create index market_observations_mint_time on public.market_observations (mint, fetched_at desc);

create table public.investigations (
  id bigint generated always as identity primary key,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'published', 'abstained', 'failed')),
  trigger text not null check (trigger in ('scheduled', 'shock', 'manual')),
  mint text not null references public.watchlist (mint),
  symbol text not null,
  phase text,
  risk_score integer check (risk_score between 0 and 100),
  insight text,
  assessment jsonb,
  metrics jsonb,
  tool_trace jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  error text,
  failed_phase text,
  model text,
  prompt_version text,
  assessment_hash text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  duration_ms integer
);

-- The agent runs one investigation at a time; enqueueing while one is active is a no-op.
create unique index investigations_single_active
  on public.investigations ((true))
  where status in ('queued', 'running');

create index investigations_created on public.investigations (created_at desc);
create index investigations_mint_created on public.investigations (mint, created_at desc);

create table public.market_events (
  id bigint generated always as identity primary key,
  mint text not null references public.watchlist (mint),
  kind text not null check (kind in ('price_drop', 'liquidity_drop')),
  change_pct numeric not null,
  window_minutes integer not null,
  bucket timestamptz not null,
  detected_at timestamptz not null default now(),
  investigation_id bigint references public.investigations (id),
  -- One event per mint, kind and window bucket.
  unique (mint, kind, bucket)
);

alter table public.watchlist enable row level security;
alter table public.market_observations enable row level security;
alter table public.investigations enable row level security;
alter table public.market_events enable row level security;

-- Mainnet SPL mints whose holder lists Helius can return (very widely held tokens such as
-- USDC or wrapped SOL are refused by getTokenLargestAccounts).
insert into public.watchlist (mint, symbol, name) values
  ('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'JUP', 'Jupiter'),
  ('jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', 'JTO', 'Jito'),
  ('HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', 'PYTH', 'Pyth Network'),
  ('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'BONK', 'Bonk'),
  ('EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', 'WIF', 'dogwifhat'),
  ('orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', 'ORCA', 'Orca'),
  ('7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'POPCAT', 'Popcat'),
  ('MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5', 'MEW', 'cat in a dogs world');
