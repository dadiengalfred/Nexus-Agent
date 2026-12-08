-- Gap Scanner: one row per watchlist token per scan of its DEX pools.
-- Separate from investigations; rebuilt continuously by the worker and pruned after 24h.
create table public.gap_scans (
  id bigint generated always as identity primary key,
  mint text not null references public.watchlist (mint) on delete cascade,
  scanned_at timestamptz not null,
  pools_scanned integer not null,
  pools jsonb not null,
  best jsonb,
  gross_gap_pct numeric,
  profit_usd numeric,
  endpoint text not null
);

create index gap_scans_mint_time on public.gap_scans (mint, scanned_at desc);
create index gap_scans_time on public.gap_scans (scanned_at);

-- Server-only table: RLS on with no policies, so only the secret key can read or write it.
alter table public.gap_scans enable row level security;
