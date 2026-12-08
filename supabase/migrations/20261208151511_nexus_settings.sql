-- Risk weights, ranges, level bands, shock thresholds, scenario sizes and the risk-alert jump.
-- One row; the API serves it and the worker reads it before each job. Shape is validated by
-- `NexusSettings` in @repo/contracts on every read and write.
create table public.nexus_settings (
  id smallint primary key default 1 check (id = 1),
  version integer not null default 1,
  settings jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.nexus_settings (settings) values ('{
  "risk": {
    "weights": { "concentration": 30, "liquidity": 25, "volatility": 20, "sellPressure": 15, "turnover": 10 },
    "ranges": {
      "concentration": { "from": 20, "to": 80 },
      "liquidity": { "from": 5, "to": 0.2 },
      "volatility": { "from": 0, "to": 25 },
      "sellPressure": { "from": 50, "to": 75 },
      "turnover": { "from": 1, "to": 10 }
    },
    "riseWeight": 0.5,
    "minTradesForSellPressure": 20,
    "minCoverage": 0.5
  },
  "bands": { "mediumFrom": 30, "highFrom": 60 },
  "detector": { "windowMinutes": 15, "priceDropPct": 15, "liquidityDropPct": 25, "maxBaselineSkewMinutes": 10 },
  "scenarios": { "alphas": [0, 0.1, 0.3] },
  "alerts": { "riskJumpPoints": 15 }
}'::jsonb);

-- Server-only table: RLS on with no policies.
alter table public.nexus_settings enable row level security;
