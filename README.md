# Nexus

**An AI agent that investigates Solana tokens on its own, and shows its evidence for every claim.**

Nexus watches a list of Solana tokens around the clock using live CoinGecko market data. When a
token suddenly drops (price or liquidity), and on a regular schedule, it opens an investigation: it
gathers market, pool and holder data, scores how fragile the token is with fixed rules, models what
happens if its biggest holders sell, and has an LLM write up the findings. Every sentence the model
writes must point to a piece of evidence Nexus actually fetched. If the evidence is too thin, Nexus
refuses to publish and says why.

|                      |                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------- |
| **Live app**         | https://nexus-agent-seven-pi.vercel.app (one click: "Sign in with the judge account")   |
| **Judge login**      | `judge@example.com` / `nexus-judge-2026` (read-only; or create your own account)        |
| **Public API**       | https://213-199-32-40.sslip.io (try [`/health`](https://213-199-32-40.sslip.io/health)) |
| **Telegram channel** | https://t.me/nexuscoingeckoagent (live alerts and the daily brief, posted by the bot)   |
| **Demo video**       | https://youtu.be/GzsM54Zd6I4                                                            |
| **Launch thread**    | https://x.com/dadiengalfred/status/2131193947745898825                                  |
| **Hackathon track**  | Long Tail: AI Agents                                                                    |

> Scores are conditional, structural risk assessments. They are not predictions or investment advice.

---

## Contents

1. [The problem, in plain words](#the-problem-in-plain-words)
2. [Words used on this page](#words-used-on-this-page)
3. [Screenshots](#screenshots)
4. [What the agent does, step by step](#what-the-agent-does-step-by-step)
5. [How every number is calculated](#how-every-number-is-calculated)
6. [What you can do in the dashboard](#what-you-can-do-in-the-dashboard)
7. [How CoinGecko API is used](#how-coingecko-api-is-used)
8. [How Solana is used](#how-solana-is-used)
9. [How the AI is kept honest](#how-the-ai-is-kept-honest)
10. [What was built during the hackathon](#what-was-built-during-the-hackathon)
11. [Run it yourself](#run-it-yourself)
12. [Deploy](#deploy)
13. [Configuration](#configuration)
14. [API reference](#api-reference)
15. [Project layout](#project-layout)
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

| Word                    | Meaning                                                                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Watchlist**           | The tokens Nexus follows (JUP, JTO, PYTH, BONK, WIF, ORCA, POPCAT and MEW to start).                                                                                                                                                                               |
| **Shock**               | A sudden drop: price down 15% or liquidity down 25% within 15 minutes. It triggers an investigation at once.                                                                                                                                                       |
| **Investigation (run)** | One full pass of the agent on one token: collect evidence, score, model, write up, check, publish.                                                                                                                                                                 |
| **Evidence**            | Each piece of data the agent fetched, stored with an ID, its source, endpoint and fetch time.                                                                                                                                                                      |
| **Risk score (0–100)**  | A fixed formula over five measures: holder concentration, liquidity, volatility, sell pressure and turnover. The AI never sets it. Low below 30, medium 30–59, high 60+. The full formula is in [How every number is calculated](#how-every-number-is-calculated). |
| **Coverage**            | The share of the score's points that are backed by real data. Below 50%, Nexus abstains.                                                                                                                                                                           |
| **Stress scenario**     | A model, not an observation: "if the top 10 holders sold 10% of their tokens into today's pools, the price would fall about X%".                                                                                                                                   |
| **Abstain**             | Nexus declines to publish an assessment, and says why (too little data, or the AI's write-up failed the checks).                                                                                                                                                   |
| **Gap**                 | The same token priced differently in two pools, after fees.                                                                                                                                                                                                        |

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
- **sends alerts and the brief to Telegram**, if a bot is configured. The live deployment posts to
  the public channel [Nexus Agent](https://t.me/nexuscoingeckoagent) (over 100 alerts since 9 Dec).

---

## How every number is calculated

Nothing below is decided by the AI. Each number comes from a fixed formula in
[`packages/nexus/src`](packages/nexus/src), so the same inputs always give the same output. The
weights and thresholds are stored settings (table `nexus_settings`) that an admin can change in the
dashboard. The values shown here are the defaults, and they are also what the live deployment uses.

### 1. The shock detector

Every minute the worker reads each watched token's price and DEX liquidity from CoinGecko. For each
token it then compares the newest reading with a **baseline**: the reading from one window earlier.

```math
\text{change}\,\% = \frac{\text{now} - \text{baseline}}{\text{baseline}} \times 100
```

| Rule                     | Value                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Window                   | 15 minutes                                                                                    |
| Baseline age             | Between 15 and 25 minutes old (the window plus up to 10 minutes of slack). Otherwise skipped. |
| **Price shock**          | price change ≤ **−15%**                                                                       |
| **Liquidity shock**      | liquidity change ≤ **−25%**                                                                   |
| Duplicate protection     | At most one event per token, per kind, per 15-minute bucket (`floor(now / 15 min)`).          |
| Missing or zero baseline | No change is computed, so no shock can fire.                                                  |

A shock queues an investigation of that token at once and raises a shock alert.

### 2. The five inputs

An investigation first collects evidence, then reads these inputs from it:

| Input            | Where it comes from                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Top-10 share (%) | Solana RPC: `getTokenLargestAccounts` summed over the 10 largest accounts, divided by `getTokenSupply`.  |
| Liquidity (USD)  | CoinGecko onchain token: `total_reserve_in_usd` (all of the token's DEX pools together).                 |
| Market cap (USD) | CoinGecko onchain token.                                                                                 |
| 24h price change | The token's top pool: the first pool CoinGecko's pools endpoint returns (`price_change_percentage.h24`). |
| Buys, sells      | The same pool's 24h buy and sell transaction counts.                                                     |
| 24h volume (USD) | CoinGecko onchain token.                                                                                 |

The top-10 share is computed on raw integer amounts (`bigint`), never as floating point:

```math
\text{top10\_share} = \frac{\left\lfloor \dfrac{\sum_{i=1}^{10} \text{balance}_i \times 10\,000}{\text{supply}} \right\rfloor}{100}
```

That gives a percentage with two decimals, exact to the last unit of the token.

### 3. The risk score (0–100)

The score adds up points from five measures. Each measure has a **weight** (its maximum points) and
a **range**. At the "safe" end of the range it scores 0 points, at the "risky" end it scores its full
weight, and in between it scales in a straight line. Outside the range it is capped.

The scaling function used everywhere is:

```math
\text{ramp}(v, \text{from}, \text{to}) = \min\!\left(1,\ \max\!\left(0,\ \frac{v - \text{from}}{\text{to} - \text{from}}\right)\right)
```

It also works for ranges that run backwards (`from` larger than `to`), which the liquidity measure
uses, because less liquidity is riskier.

| Measure           | What is measured                    |  Weight | Range (0 points → full points) | Points                                        |
| ----------------- | ----------------------------------- | ------: | ------------------------------ | --------------------------------------------- |
| **Concentration** | top-10 share of supply, %           |      30 | 20% → 80%                      | `ramp(share, 20, 80) × 30`                    |
| **Liquidity**     | liquidity ÷ market cap × 100, %     |      25 | 5% → 0.2% (log scale)          | `ramp(log10(ratio), log10 5, log10 0.2) × 25` |
| **Volatility**    | 24h price change of the top pool, % |      20 | 0% → 25%                       | `ramp(move, 0, 25) × 20`                      |
| **Sell pressure** | sells ÷ (buys + sells) × 100, %     |      15 | 50% → 75%                      | `ramp(sell share, 50, 75) × 15`               |
| **Turnover**      | 24h volume ÷ liquidity, times       |      10 | 1× → 10×                       | `ramp(turnover, 1, 10) × 10`                  |
|                   |                                     | **100** |                                |                                               |

Details of each measure:

- **Liquidity is on a log scale**, because depth matters in orders of magnitude: going from 5% to
  0.5% of market cap is as bad as going from 0.5% to 0.05%. A ratio of 0 or less scores the full 25
  points.
- **Volatility counts falls fully and rises at half weight.** A 10% fall counts as a move of 10; a
  10% rise counts as a move of 10 × 0.5 = 5.

  ```math
  \text{move} = \begin{cases} -\Delta & \text{if } \Delta < 0 \\ 0.5 \times \Delta & \text{if } \Delta \ge 0 \end{cases}
  ```
- **Sell pressure needs at least 20 trades** in 24 hours. With fewer, the share is too noisy and the
  measure counts as missing.
- **Turnover** above 1× means the pool's whole liquidity changed hands more than once in a day,
  which is typical of churn and speculative trading.

**Combining the measures.** A measure whose data is missing gives no points and is also taken out of
the maximum, so missing data never counts as safe:

```math
\text{score} = \operatorname{round}\!\left(100 \times \frac{\sum_{\text{measures with data}} \text{points}}{\sum_{\text{measures with data}} \text{weight}}\right)
\qquad
\text{coverage} = \frac{\sum_{\text{measures with data}} \text{weight}}{100}
```

Each measure's points are rounded to two decimals before they are added up.

**Bands:**

| Band   | Score  |
| ------ | ------ |
| LOW    | 0–29   |
| MEDIUM | 30–59  |
| HIGH   | 60–100 |

**Worked example.** A token with top-10 share 45%, liquidity $2M, market cap $100M, top pool −8% in
24h, 600 buys and 900 sells, and $6M volume:

| Measure       | Input             | Calculation                                                                     | Points                        |
| ------------- | ----------------- | ------------------------------------------------------------------------------- | ----------------------------- |
| Concentration | 45%               | (45 − 20) ÷ (80 − 20) = 0.417 → × 30                                            | 12.50                         |
| Liquidity     | 2M ÷ 100M = 2%    | (log 2 − log 5) ÷ (log 0.2 − log 5) = (0.301 − 0.699) ÷ (−1.398) = 0.285 → × 25 | 7.12                          |
| Volatility    | −8% → move 8      | 8 ÷ 25 = 0.32 → × 20                                                            | 6.40                          |
| Sell pressure | 900 ÷ 1,500 = 60% | (60 − 50) ÷ 25 = 0.4 → × 15                                                     | 6.00                          |
| Turnover      | 6M ÷ 2M = 3×      | (3 − 1) ÷ 9 = 0.222 → × 10                                                      | 2.22                          |
| **Total**     |                   | 34.24 ÷ 100 × 100                                                               | **34**, MEDIUM, coverage 100% |

If the holder data had failed, concentration would drop out: 21.74 points out of 70 possible gives a
score of 31 with 70% coverage.

### 4. Abstaining

An investigation is published only if all of these hold. Otherwise it is stored as **abstained**,
with the reason shown:

1. coverage ≥ **50%**;
2. the stress scenarios could run (they need a price, liquidity and holder data);
3. the AI submitted findings that pass validation (section 8).

The score is still shown on an abstained run. Only the written assessment is held back.

### 5. Stress scenarios ("what if the top holders sell")

All of a token's DEX liquidity is treated as **one constant-product pool** (the `x · y = k` rule
used by most DEXes), with half its USD value on each side:

```math
y = \frac{\text{liquidity}}{2} \ \ (\text{USD side}) \qquad x = \frac{y}{P} \ \ (\text{token side}) \qquad k = x \cdot y
```

where `P` is the current price. A scenario sells a share **α** of the top-10 accounts' tokens `T`
into that pool all at once:

```math
d = \alpha \cdot T \qquad x' = x + d \qquad y' = \frac{k}{x'} \qquad P' = \frac{y'}{x'} = P\left(\frac{x}{x + d}\right)^{2}
```

| Output         | Formula                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------- |
| Price impact   | `(P' − P) ÷ P × 100`, shown no lower than −99.99% (a constant-product price never reaches zero) |
| Sale value     | `d × P` (at today's price)                                                                      |
| Proceeds       | `y − y'` (what the sellers would actually get)                                                  |
| Liquidity left | `2 × y'`                                                                                        |

Nexus runs **α = 0** (the baseline, no one sells), **α = 0.1** and **α = 0.3**. It also reports
how big a sale moves the price exactly 10%:

```math
\left(\frac{x}{x + d}\right)^{2} = 1 - 0.1 \;\Rightarrow\; d_{10\%} = x\left(\frac{1}{\sqrt{0.9}} - 1\right) \approx 0.0541\,x \qquad \text{in USD: } d_{10\%} \times P
```

**Worked example.** Price $1, liquidity $2M, top-10 accounts hold 5M tokens. Then y = $1M and
x = 1M tokens.

| α   | Tokens sold | x'   | y'       | Price after | Impact |
| --- | ----------- | ---- | -------- | ----------- | ------ |
| 0   | 0           | 1M   | $1M      | $1.00       | 0%     |
| 0.1 | 0.5M        | 1.5M | $666,667 | $0.444      | −55.6% |
| 0.3 | 1.5M        | 2.5M | $400,000 | $0.160      | −84.0% |

A $54,093 sale would move this token's price by 10%.

These are conditional models, not forecasts. Real liquidity is split across pools, routed, partly
concentrated-liquidity, and arbitraged, and the largest accounts may be pools, exchanges or locked
vesting rather than independent sellers. Every result carries these assumptions.

### 6. Position check

For a position of `A` dollars, using the same pool (`y = liquidity ÷ 2`, `x = y ÷ P`) and a flat
**0.3%** swap fee `f`:

| Quantity                      | Formula                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Tokens received on a buy      | `t = x · A(1 − f) ÷ (y + A(1 − f))`                                                                                |
| Entry cost                    | `(A − t·P) ÷ A × 100`                                                                                              |
| Price after the buy           | `(y + A(1 − f))² ÷ (x · y)`                                                                                        |
| Exit proceeds                 | sell `s = A ÷ P` tokens: `y · s(1 − f) ÷ (x + s(1 − f))`                                                           |
| Exit cost                     | `(A − proceeds) ÷ A × 100`                                                                                         |
| Price after the sale          | `x · y ÷ (x + s(1 − f))²`                                                                                          |
| Round trip                    | buy, let arbitrage bring the pool back to today's price, then sell the `t` tokens: `y · t(1 − f) ÷ (x + t(1 − f))` |
| Largest buy for slippage `s`  | `y · s` (fee not included)                                                                                         |
| Largest sale for slippage `s` | `y · s ÷ (1 − s)` (fee not included)                                                                               |

The size table is shown for slippage of 1%, 2% and 5%. The "largest size" formulas come from the
average fill price: buying `A` dollars fills on average `A ÷ y` above the price, and selling `s`
tokens fills `s ÷ (x + s)` below it.

The round trip deliberately does not sell back into the pool the buy just moved, because that would
recover your own price impact, which real markets (arbitrage bots) do not allow.

Liquidity grade: exit cost under **1%** is _deep_, under **5%** _moderate_, otherwise _thin_. If the
token has a recent investigation, the page also shows the position's value after the α = 0.3
scenario: `A × (1 + impact ÷ 100)`.

### 7. Gap scanner

Every 2 minutes, for each token, the scanner takes the token's CoinGecko pools and keeps only pools
with at least **$10,000** in reserves and at least **100 trades** in 24 hours. The fee is read from
the pool's name when it ends in a percentage (for example "0.05%"), otherwise 0.3% is assumed.

It compares the **cheapest** pool (A, buy there) with the **dearest** pool (B, sell there):

```math
\text{gross gap}\,\% = \left(\frac{P_B}{P_A} - 1\right) \times 100
\qquad
\text{net gap}\,\% = \left(\frac{P_B\,(1 - f_B)(1 - f_A)}{P_A} - 1\right) \times 100
```

The net gap is what is left after paying both fees on a very small trade. If it is positive, some
trade size makes a profit. Each pool is modeled as constant-product with half its reserve on each
side. Spending `q` dollars:

```math
\text{tokens} = \frac{x_A \cdot q(1 - f_A)}{y_A + q(1 - f_A)}
\qquad
\text{profit}(q) = \frac{y_B \cdot \text{tokens}(1 - f_B)}{x_B + \text{tokens}(1 - f_B)} - q
```

Profit first rises with size, then falls as slippage eats the gap. A ternary search (100 steps over
`0 … y_A`) finds the size with the highest profit.

A gap **alert** fires when the best trade is profitable (more than $0.01), the net gap is at least
**1%**, and the modeled profit is at least **$1** (both thresholds are settings). The alert is a
_warning_ when the net gap is at least twice the threshold, otherwise a _notice_. Network fees and
converting into each pool's quote token are not included.

### 8. Checking the AI's write-up

Before anything is published:

| Check                    | Rule                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Every claim is sourced   | Each observation, hypothesis and counter-evidence cites evidence IDs, and every ID must exist in this run.                       |
| Scenarios are used       | At least one claim cites the stress-scenario evidence.                                                                           |
| No predictions or advice | Text matching `guarantee(d)`, `certain(ly) to`, `will crash / pump / moon / dump / collapse`, `buy now`, `sell now` is rejected. |
| Tool arguments           | Parsed and validated with zod before any tool runs.                                                                              |

A failed check is sent back to the model with the list of problems, and it gets one more try. If
the second submission also fails, the run abstains.

The published assessment is fingerprinted:

```math
\text{hash} = \operatorname{SHA\text{-}256}(\text{canonical JSON of the assessment})
```

Canonical JSON sorts the keys, so the same assessment always gives the same hash. Changing one word
changes the hash.

### 9. Alert rules

| Alert     | Fires when                                                                                                                                                                                                                           | Severity          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| **Shock** | the detector finds a price drop ≥ 15% or a liquidity drop ≥ 25% in 15 minutes (section 1)                                                                                                                                            | warning           |
| **Risk**  | the score moves into HIGH (previous < 60 ≤ new)                                                                                                                                                                                      | warning           |
| **Risk**  | the score rises by **15 points or more** since the token's previous investigation                                                                                                                                                    | notice            |
| **Gap**   | section 7                                                                                                                                                                                                                            | notice or warning |
| **Brief** | once a day at 06:00 UTC: the last 24 hours as plain facts (runs, scores, price and liquidity moves, gaps, alerts), computed in code. An optional short AI intro is dropped unless every number in it already appears in those facts. | info              |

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

- **The score is not the AI's.** It comes from a fixed formula (written out in
  [How every number is calculated](#how-every-number-is-calculated)), so the same data always gives
  the same score.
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

Everything in this repository was built from 1 Dec 2026 onwards (first commit 9 Dec):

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
| `supabase/`          | Local Supabase config and SQL migrations                                                   |

---

## Data attribution

Data provided by [CoinGecko](https://www.coingecko.com). On-chain data provided by
[GeckoTerminal](https://www.geckoterminal.com). Holder data via [Helius](https://www.helius.dev).

Nexus is an independent project and is not affiliated with or endorsed by any of these providers.
