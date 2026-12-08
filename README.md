# Nexus: autonomous Solana risk investigator

Nexus watches a list of Solana tokens with live CoinGecko market data. When a token shocks
(price down 15% or liquidity down 25% in 15 minutes), and on a fixed schedule, it runs an
investigation:

1. **Market data** (CoinGecko on-chain token): price, DEX liquidity, market cap, volume.
2. **Pool liquidity** (CoinGecko top pools): reserves, 24h change, buy/sell flow, paired tokens.
3. **Holder scan** (Helius RPC): supply and largest token accounts, giving top-10 concentration.
4. **Risk scoring**: a deterministic 0–100 structural-risk score with a data-coverage measure.
5. **Stress scenarios** (modeled, not observed): the top-10 accounts sell 0% (baseline), 10% and 30%
   into the token's real DEX liquidity (aggregate constant-product model), plus the USD sell size
   that moves price 10%.
6. **LLM analysis**: the model may inspect related tokens and run extra scenarios (`run_scenarios`),
   then submits structured findings. Every claim must cite evidence IDs.
7. **Validation**: unknown evidence or predictive wording is rejected, and at least one scenario must
   be cited; the model never sets the score.
8. **Publish or abstain**: the assessment is hashed (SHA-256, canonical JSON) and stored with its full
   tool trace. Low coverage or an invalid narrative produces an explicit abstention.

Scores are conditional structural-risk assessments, not predictions or investment advice.

TypeScript monorepo: Fastify API, worker, Vite + React dashboard, Supabase Postgres, Upstash Redis.

## Quick start

```bash
pnpm install
cp .env.example .env    # fill in keys
pnpm check              # lint + typecheck + tests
pnpm smoke              # verify your API keys against live providers
pnpm exec supabase start        # local Postgres (Docker)
pnpm exec supabase db reset     # apply migrations + seed the watchlist
pnpm --filter @repo/api dev     # API on :4000
pnpm --filter @repo/worker dev  # the agent
pnpm --filter @repo/web dev     # dashboard on http://127.0.0.1:3000
```

## Deploy (own server)

```bash
cp .env.example .env    # fill in keys, including Supabase
docker compose up -d --build
```

Runs `api` (127.0.0.1:4000), `worker`, and `web` (static dashboard, 127.0.0.1:3000). Put a
reverse proxy (Caddy/Nginx) with TLS in front of both. Set `PUBLIC_API_BASE` to the API's public
URL before building `web`, and add the dashboard's origin to `API_CORS_ORIGINS`.

## Layout

| Path                 | Purpose                                                           |
| -------------------- | ----------------------------------------------------------------- |
| `apps/api`           | HTTP API (Fastify)                                                |
| `apps/worker`        | Nexus jobs: market polling, shock detection, investigations       |
| `apps/web`           | Nexus dashboard (Vite + React)                                    |
| `packages/cache`     | Upstash Redis client                                              |
| `packages/contracts` | Shared schemas and types                                          |
| `packages/db`        | Postgres access, zod-validated rows                               |
| `packages/nexus`     | Agent: detector, risk score, evidence tools, LLM loop             |
| `packages/http`      | Resilient HTTP client (timeouts, retries, rate limits, redaction) |
| `packages/providers` | CoinGecko and Helius clients                                      |
| `packages/llm`       | OpenAI-compatible LLM client (NVIDIA, DeepSeek, ...)              |
| `packages/runtime`   | Env validation, logging, shutdown                                 |
| `supabase/`          | Local Supabase config and SQL migrations                          |

## API

| Route              | Purpose                                                             |
| ------------------ | ------------------------------------------------------------------- |
| `GET /v1/runs`     | Investigations, newest first                                        |
| `GET /v1/runs/:id` | One investigation: assessment, evidence, tool trace                 |
| `POST /v1/runs`    | Start a manual investigation (rate limited, no auth)                |
| `GET /v1/status`   | Agent state, schedule, provider stats, SOL price, slot              |
| `GET /v1/markets`  | Watchlist with latest CoinGecko data and 24h series                 |
| `GET /v1/position` | Entry/exit cost of a USD position against live DEX liquidity        |
| `GET /v1/gaps`     | Cross-pool price gaps per token, with modeled arbitrage size        |
| `GET /v1/alerts`   | Alert feed: gap, shock and risk alerts plus the daily morning brief |

## Data attribution

Market data provided by [CoinGecko](https://www.coingecko.com). Solana data via
[Helius](https://www.helius.dev).
