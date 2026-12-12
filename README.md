# Nexus

**An AI agent that investigates Solana tokens on its own, and shows its evidence for every claim.**

Nexus watches a list of Solana tokens around the clock using live CoinGecko market data. When a
token suddenly drops (price or liquidity), and on a regular schedule, it opens an investigation: it
gathers market, pool and holder data, scores how fragile the token is with fixed rules, models what
happens if its biggest holders sell, and has an LLM write up the findings. Every sentence the model
writes must point to a piece of evidence Nexus actually fetched. If the evidence is too thin, Nexus
refuses to publish and says why.

|                     |                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------- |
| **Live app**        | https://nexus-agent-seven-pi.vercel.app (one click: "Sign in with the judge account")   |
| **Judge login**     | `judge@example.com` / `nexus-judge-2026` (read-only; or create your own account)        |
| **Public API**      | https://213-199-32-40.sslip.io (try [`/health`](https://213-199-32-40.sslip.io/health)) |
| **Demo video**      | https://youtu.be/GzsM54Zd6I4                                                            |
| **Launch thread**   | https://x.com/dadiengalfred/status/2131193947745898825                                  |
| **Hackathon track** | Long Tail: AI Agents                                                                    |

> Scores are conditional, structural risk assessments. They are not predictions or investment advice.

We also built two separate entries, **Keel** and **Stratum**, in their own repositories. See
[Related projects](#related-projects).

---

## Contents

1. [The problem, in plain words](#the-problem-in-plain-words)
2. [Words used on this page](#words-used-on-this-page)
3. [Screenshots](#screenshots)
4. [What the agent does, step by step](#what-the-agent-does-step-by-step)
5. [What you can do in the dashboard](#what-you-can-do-in-the-dashboard)
6. [How CoinGecko API is used](#how-coingecko-api-is-used)
7. [How Solana is used](#how-solana-is-used)
8. [How the AI is kept honest](#how-the-ai-is-kept-honest)
9. [What was built during the hackathon](#what-was-built-during-the-hackathon)
10. [Run it yourself](#run-it-yourself)
11. [Deploy](#deploy)
12. [Configuration](#configuration)
13. [API reference](#api-reference)
14. [Project layout](#project-layout)
15. [Related projects](#related-projects)
16. [Data attribution](#data-attribution)

---

## The problem, in plain words

When a Solana token suddenly falls, people want to know two things fast: **is this token fragile**,
and **why**? Answering that means checking several sources at once: price and volume, how much
liquidity its pools hold, who the biggest holders are and how much of the supply they control, and
what a large sale would do to the price. Done by hand, that takes time, and it is easy to miss
something or to repeat a number nobody can trace.

Chat assistants can write the summary, but they invent numbers. Nexus gives the AI only read-only
tools that fetch real data, keeps the score out of the AI's hands, and checks every claim against
the evidence before anything is published.

**Who it is for:** traders, analysts and community moderators who want a fast, sourced read on a
Solana token when it moves, without trusting an AI's memory.

---

## Words used on this page

| Word                    | Meaning                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Watchlist**           | The tokens Nexus follows (JUP, JTO, PYTH, BONK, WIF, ORCA, POPCAT and MEW to start).                                                                                     |
| **Shock**               | A sudden drop: price down 15% or liquidity down 25% within 15 minutes. It triggers an investigation at once.                                                             |
| **Investigation (run)** | One full pass of the agent on one token: collect evidence, score, model, write up, check, publish.                                                                       |
| **Evidence**            | Each piece of data the agent fetched, stored with an ID, its source, endpoint and fetch time.                                                                            |
| **Risk score (0–100)**  | A fixed formula over five measures: holder concentration, liquidity, volatility, sell pressure and turnover. The AI never sets it. Low below 30, medium 30–59, high 60+. |
| **Coverage**            | How much of the data the score needs was actually available. Below 50%, Nexus abstains.                                                                                  |
| **Stress scenario**     | A model, not an observation: "if the top 10 holders sold 10% of their tokens into today's pools, the price would fall about X%".                                         |
| **Abstain**             | Nexus declines to publish an assessment, and says why (too little data, or the AI's write-up failed the checks).                                                         |
| **Gap**                 | The same token priced differently in two pools, after fees.                                                                                                              |

---

## Screenshots

|                                                                                          |                                                                                         |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Overview: watchlist, risk and recent investigations](docs/screenshots/overview.png)    | ![An investigation: score, evidence and tool trace](docs/screenshots/investigation.png) |
| ![All investigations, each with its score and hash](docs/screenshots/investigations.png) | ![Gap scanner: cross-pool price gaps after fees](docs/screenshots/gap-scanner.png)      |

---

## What the agent does, step by step

```
 every minute: poll prices ──► shock detector ──┐
 every 10 minutes: next token in rotation ──────┼──► investigation queue (Postgres)
 a user presses "Run" ──────────────────────────┘            │
                                                             ▼
   1 market data ─► 2 pools ─► 3 holders ─► 4 risk score ─► 5 stress scenarios
                                                             │
                                  6 LLM analysis (read-only tools, must cite evidence)
                                                             │
                                  7 validation ─► 8 publish (hashed) or abstain
                                                             │
                                  alerts ─► dashboard + Telegram
```

1. **Market data** (CoinGecko onchain): price, DEX liquidity, market cap, 24h volume.
2. **Pool liquidity** (CoinGecko onchain pools): reserves, 24h change, buys and sells, paired token.
3. **Holder scan** (Solana RPC via Helius): total supply and the largest token accounts, giving the
   share of supply held by the top 10.
4. **Risk score:** a deterministic 0–100 score from five weighted measures, plus a coverage figure.
   Weights and thresholds are stored settings that an admin can change in the dashboard.
5. **Stress scenarios** (modelled, not observed): the top 10 accounts sell 0%, 10% and 30% of their
   balance into the token's real DEX liquidity, plus the dollar sale that would move the price 10%.
6. **LLM analysis:** the model can call read-only tools (`inspect_market`, `inspect_pools`,
   `inspect_holders`, `run_scenarios`) to look at related tokens or test more scenarios, then
   submits structured findings with `submit_assessment`. Every claim must cite evidence IDs.
7. **Validation:** a claim that cites unknown evidence is rejected, predictive wording ("will
   crash") is rejected, and at least one scenario must be cited. The model never sets the score.
8. **Publish or abstain:** the assessment is hashed (SHA-256 over canonical JSON) and stored with its
   full tool trace. Too little data, or a write-up that fails validation, gives an explicit
   abstention instead.

Alongside investigations, the worker also:

- **scans for price gaps** between a token's pools every 2 minutes and alerts when the gap after
  fees, and the modelled profit, both cross the thresholds;
- **raises alerts** for shocks, for risk scores that jump by 15 points or more, and for scores that
  move into the high band;
- **writes a morning brief** every day (06:00 UTC by default);
- **sends alerts and the brief to Telegram**, if a bot is configured.

---

## What you can do in the dashboard

Open the live app, create an account on the sign-up page, and you land on the dashboard.

| Section            | What it shows                                                                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**       | The watchlist at a glance: latest risk scores, recent investigations, agent status.                                                                                                       |
| **Markets**        | Every watched token with live CoinGecko price, liquidity and a 24h chart.                                                                                                                 |
| **Investigations** | Every run, newest first. Open one to read the assessment, each claim's evidence, the stress scenarios and the full tool trace. Press **Run** to start a new investigation (rate limited). |
| **Agent**          | What the agent is doing now, its schedule and its queue.                                                                                                                                  |
| **Alerts**         | Shock, risk-jump and gap alerts, plus the daily morning brief.                                                                                                                            |
| **Gaps**           | Price differences between a token's pools, after fees, with the modelled trade size.                                                                                                      |
| **Holders**        | The largest holders of a token and how much of the supply they hold.                                                                                                                      |
| **Position**       | The cost of entering or exiting a dollar position against live DEX liquidity.                                                                                                             |
| **Services**       | The health of every data provider: calls, errors and latency.                                                                                                                             |
| **Profile**        | Your account.                                                                                                                                                                             |

Accounts created through sign-up can start investigations. Accounts given the `viewer` role can
only look.

---

## How CoinGecko API is used

CoinGecko is the agent's main source of market data. Every response becomes a piece of evidence
with its endpoint and fetch time.

| Endpoint                                                | Used for                                                                                                                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Polls price and liquidity for the whole watchlist every minute. This feeds the shock detector and the Markets page.                                                 |
| `GET /onchain/networks/solana/tokens/{address}`         | Market evidence in an investigation (`inspect_market`): price, DEX liquidity, market cap, 24h volume.                                                               |
| `GET /onchain/networks/solana/tokens/{address}/pools`   | Pool evidence (`inspect_pools`): reserves, buys and sells, paired tokens. The stress model sells into this liquidity. The gap scanner compares these pools' prices. |
| `GET /simple/price`                                     | SOL's price for the status bar.                                                                                                                                     |
| `GET /ping`                                             | Provider health on the Services page.                                                                                                                               |

All calls go through one HTTP client with timeouts, retries, rate limiting, secret redaction and
response validation (zod). It works with a free Demo key or a Pro/Analyst key (`COINGECKO_PLAN`).

---

## How Solana is used

- **Holder evidence:** `getTokenSupply` and `getTokenLargestAccounts` on Solana mainnet, through
  Helius, to measure how concentrated each token's supply is.
- **Chain status:** `getSlot` shows the current Solana slot on the dashboard.
- **On-chain markets:** all prices, pools and liquidity are Solana DEX data (Raydium, Orca, Meteora
  and others), read through CoinGecko's onchain API.
- Raw token amounts stay as integers (`bigint`) end to end.

Nexus only reads. It never asks for a signature or builds a transaction.

---

## How the AI is kept honest

- **The score is not the AI's.** It comes from a fixed formula, so the same data always gives the
  same score.
- **Read-only tools.** The AI can only fetch data and run the stress model; it cannot invent
  inputs. Tool arguments are validated with zod.
- **Cite or be rejected.** Every claim must reference evidence IDs that exist in this run.
- **No predictions.** Wording such as "will crash" or "guaranteed" fails validation.
- **Abstain rather than guess.** Low coverage or a failed write-up gives a clear abstention.
- **Tamper-evident.** Each published assessment is hashed, and the full tool trace is stored.
- **Swappable model.** Any OpenAI-compatible endpoint works, with an optional automatic fallback
  (we run OpenAI first and NVIDIA as the backup).

---

## What was built during the hackathon

Everything in this repository was built from 1 Dec 2026 onwards (first commit 9 Dec).

One thing is reused: the dashboard's **visual design and layout components** were adapted from our
own earlier bounty project,
[Autonomous-Agent-Bounty-OOBE-x-Ace-Data-Cloud](https://github.com/dadiengalfred/Autonomous-Agent-Bounty-OOBE-x-Ace-Data-Cloud).
Its data, agent and backend were not reused.

**New for this hackathon:**

- the agent: shock detector, scheduler and queue, evidence tools, LLM tool loop, validation and
  abstention;
- the deterministic risk score with stored, editable settings;
- stress scenarios against real DEX liquidity;
- the gap scanner, alerts, morning brief and Telegram delivery;
- the CoinGecko and Helius clients, and the resilient HTTP client;
- the API, sign-in, database schema, and every dashboard page's data and logic.

---

## Run it yourself

### 1. What you need

- Node.js 24 or newer, and pnpm (`npm install -g pnpm`)
- Docker (for the local database)
- A CoinGecko API key (a free Demo key works), a Helius API key (the free tier works), and an API
  key for any OpenAI-compatible LLM

### 2. Get the code and install

```bash
git clone https://github.com/dadiengalfred/Nexus-Agent.git
```
```bash
cd Nexus-Agent && pnpm install
```

### 3. Add your keys

```bash
cp .env.example .env
```

Open `.env` and fill in the keys. Every setting is explained in the file. To check your keys
against the live providers (this uses a few calls of your quota):

```bash
pnpm smoke
```

### 4. Start the database

This starts local Supabase in Docker, then creates the tables and adds the watchlist:

```bash
pnpm exec supabase start
```
```bash
pnpm exec supabase db reset
```

Copy the local `DATABASE_URL`, `SUPABASE_URL` and keys that `supabase start` prints into `.env`.

### 5. Run

Checks first (lint, typecheck and tests; no network calls):

```bash
pnpm check
```

Then each part in its own terminal:

```bash
pnpm --filter @repo/api dev
```
The API on http://127.0.0.1:4000.

```bash
pnpm --filter @repo/worker dev
```
The agent: polling, shock detection, investigations, gap scans, alerts.

```bash
pnpm --filter @repo/web dev
```
The dashboard on http://127.0.0.1:3000. Create an account on the sign-up page.

---

## Deploy

On your own server:

```bash
cp .env.example .env
```
```bash
docker compose up -d --build
```

This runs `api` (127.0.0.1:4000), `worker`, and `web` (the static dashboard, 127.0.0.1:3000). Put
a TLS reverse proxy (Caddy or Nginx) in front. Set `PUBLIC_API_BASE` to the API's public URL before
building `web`, and add the dashboard's origin to `API_CORS_ORIGINS`.

### Where each part runs

| Part                          | Runs on                                        | Address                                 |
| ----------------------------- | ---------------------------------------------- | --------------------------------------- |
| API and worker (the back end) | Our own server, in Docker, behind Caddy (TLS)  | https://213-199-32-40.sslip.io          |
| Dashboard (the UI)            | Vercel, as a static site built from `apps/web` | https://nexus-agent-seven-pi.vercel.app |

Vercel only hosts the dashboard. It builds `apps/web` into static files and runs no server code:
the API and the worker never run on Vercel. Pushing to GitHub redeploys the dashboard only; the API
and worker are updated on the server with `docker compose up -d --build`.

The dashboard's production build reads the API address from `apps/web/.env.production`
(`VITE_API_BASE`, a public URL). A `VITE_API_BASE` set in Vercel's settings takes priority. On
Vercel, set the project's root directory to `apps/web`.

---

## Configuration

All settings live in `.env` (template: `.env.example`, no real keys). The main ones:

| Setting                                              | What it does                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `COINGECKO_API_KEY`, `COINGECKO_PLAN`                | CoinGecko key; plan `demo` or `pro`.                                                            |
| `HELIUS_API_KEY`, `SOLANA_CLUSTER`                   | Helius key; `mainnet` so chain data matches CoinGecko.                                          |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`           | Any OpenAI-compatible endpoint.                                                                 |
| `LLM_FALLBACK_*`                                     | Optional backup endpoint, used when the first fails or runs out of credit.                      |
| `DATABASE_URL`, `SUPABASE_*`                         | Postgres and Supabase Auth. The secret key stays on the server.                                 |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Optional. Used only by `pnpm smoke` and the `packages/cache` client; the apps run without them. |
| `NEXUS_POLL_SECONDS`                                 | How often prices are polled (default 60).                                                       |
| `NEXUS_INTERVAL_MINUTES`                             | How often a scheduled investigation runs (default 10).                                          |
| `NEXUS_GAP_SCAN_SECONDS`                             | How often pools are scanned for gaps (default 120).                                             |
| `NEXUS_BRIEF_HOUR_UTC`                               | Hour of the morning brief (default 6).                                                          |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`             | Optional Telegram delivery of alerts and the brief.                                             |
| `NEXUS_ADMIN_TOKEN`                                  | Optional token that allows changing risk settings through the API.                              |

---

## API reference

Base URL: `https://213-199-32-40.sslip.io`. Everything except `/health` and `/v1/auth/*` needs a
signed-in user (`Authorization: Bearer <token>` from `/v1/auth/login`). Only admins can send
`POST` or `PUT` requests.

| Method | Path                                                    | Returns                                                              |
| ------ | ------------------------------------------------------- | -------------------------------------------------------------------- |
| `GET`  | `/health`                                               | Whether the API is up.                                               |
| `POST` | `/v1/auth/signup`, `/v1/auth/login`, `/v1/auth/refresh` | Create an account, sign in, refresh a session.                       |
| `POST` | `/v1/auth/password`                                     | Change your password.                                                |
| `GET`  | `/v1/status`                                            | Agent state, schedule, provider stats, SOL price, current slot.      |
| `GET`  | `/v1/status/providers`                                  | Per-provider call counts, errors and latency.                        |
| `GET`  | `/v1/markets`                                           | The watchlist with the latest CoinGecko data and 24h series.         |
| `GET`  | `/v1/runs`                                              | Investigations, newest first.                                        |
| `GET`  | `/v1/runs/:id`                                          | One investigation: assessment, evidence, scenarios, tool trace.      |
| `POST` | `/v1/runs`                                              | Start an investigation now (rate limited).                           |
| `GET`  | `/v1/position`                                          | Entry and exit cost of a dollar position against live DEX liquidity. |
| `GET`  | `/v1/gaps`                                              | Price gaps between a token's pools, with the modelled trade size.    |
| `GET`  | `/v1/alerts`                                            | Gap, shock and risk alerts, plus the daily morning brief.            |
| `GET`  | `/v1/settings`                                          | Current risk weights, thresholds and detector settings.              |
| `PUT`  | `/v1/settings`                                          | Change them (admin).                                                 |

---

## Project layout

| Path                 | Purpose                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `apps/api`           | HTTP API (Fastify)                                                                         |
| `apps/worker`        | The agent's jobs: price polling, shock detection, investigations, gap scans, alerts, brief |
| `apps/web`           | The Nexus dashboard and landing page (Vite + React)                                        |
| `packages/nexus`     | The agent: detector, risk score, evidence tools, scenarios, LLM loop, alerts, brief        |
| `packages/providers` | CoinGecko and Helius clients                                                               |
| `packages/http`      | Resilient HTTP client: timeouts, retries, rate limits, redaction, validation               |
| `packages/llm`       | Provider-neutral LLM client (any OpenAI-compatible endpoint, with fallback)                |
| `packages/contracts` | Shared zod schemas and types                                                               |
| `packages/db`        | Postgres access; every row validated with zod                                              |
| `packages/cache`     | Upstash Redis client (optional; not needed to run the apps)                                |
| `packages/auth`      | Supabase sign-in                                                                           |
| `packages/runtime`   | Env validation, logging, graceful shutdown                                                 |
| `supabase/`          | Local Supabase config and SQL migrations (Keel's and Stratum's tables included)            |

---

## Related projects

Two more products, each a **separate entry in a different track**, with its own repository, users
and features:

- [**Keel**](https://github.com/dadiengalfred/Keel) (Trading & Financial Markets): stress-tests one
  person's Solana wallet and compares holding against partial exits.
- [**Stratum**](https://github.com/dadiengalfred/Stratum) (Analytics, Data & Media): public research
  on how a crash spreads between Solana tokens through shared holders, with a live early warning.

Each one is self-contained: it carries its own copy of the general plumbing from this repository
(HTTP client, CoinGecko and Helius clients, runtime, database) and installs and runs on its own.

---

## Data attribution

Data provided by [CoinGecko](https://www.coingecko.com). On-chain data provided by
[GeckoTerminal](https://www.geckoterminal.com). Holder data via [Helius](https://www.helius.dev).

Nexus is an independent project and is not affiliated with or endorsed by any of these providers.
