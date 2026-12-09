-- Keel: wallet risk analyses and paper execution. Shares this database with Nexus; every table is
-- prefixed keel_ and only the server (via DATABASE_URL) touches them.

create table public.keel_analyses (
  id uuid primary key default gen_random_uuid(),
  -- The analysed wallet: a public address. Typing it authorizes reading only.
  owner text not null,
  -- Signed-in user who ran it, if any. Anonymous analyses are allowed (read-only, public data).
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Shock grid the analysis was run with: origin, shock, liquidity withdrawal.
  params jsonb not null,
  -- Snapshots the analysis is computed from, so plans and paper fills reuse exactly this state.
  portfolio jsonb not null,
  exposure jsonb not null,
  model text not null,
  -- sha256 over the canonical JSON of params + exposure; detects later edits.
  hash text not null
);
create index keel_analyses_owner_idx on public.keel_analyses (owner, created_at desc);

create table public.keel_paper_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  analysis_id uuid not null references public.keel_analyses (id) on delete restrict,
  created_at timestamptz not null default now(),
  label text not null
);
create index keel_paper_accounts_user_idx on public.keel_paper_accounts (user_id, created_at desc);

-- One simulated execution per account (v1): a second plan would fill against stale reserves.
create table public.keel_paper_fills (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references public.keel_paper_accounts (id) on delete cascade,
  idempotency_key text not null unique,
  candidate_id text not null,
  state text not null check (state in ('RECONCILED', 'REJECTED', 'FAILED')),
  -- Legs, proceeds, cost and the policy the plan was checked against.
  result jsonb not null,
  hash text not null,
  created_at timestamptz not null default now()
);

-- Append-only. Balance per asset = sum of delta_raw; raw integer units, never floats.
create table public.keel_paper_ledger (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.keel_paper_accounts (id) on delete cascade,
  fill_id uuid references public.keel_paper_fills (id) on delete cascade,
  mint text not null,
  symbol text not null,
  decimals integer not null check (decimals between 0 and 18),
  kind text not null check (kind in ('opening', 'debit', 'credit')),
  delta_raw numeric(78, 0) not null,
  created_at timestamptz not null default now()
);
create index keel_paper_ledger_account_idx on public.keel_paper_ledger (account_id, id);

-- Server-only tables: RLS on with no policies, so browser keys can read nothing.
alter table public.keel_analyses enable row level security;
alter table public.keel_paper_accounts enable row level security;
alter table public.keel_paper_fills enable row level security;
alter table public.keel_paper_ledger enable row level security;
