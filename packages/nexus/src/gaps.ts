import type { GapOpportunity, GapPool } from "@repo/contracts";
import type { OnchainPool } from "@repo/providers";
import { cleanText } from "./evidence.ts";

/**
 * Cross-pool price-gap scanner: the same token priced differently in two DEX pools.
 *
 * Each pool is modeled as constant-product with half its reserve on each side. The arbitrage is
 * "buy in the cheapest pool, sell in the dearest", sized to maximise profit after both pools'
 * fees and slippage. An observed gap, not a guaranteed trade: prices are polled, CLMM pools are
 * not constant-product, and bots compete for the same gap.
 */
export const GAP_MODEL = "two-pool-constant-product-v1";
export const DEFAULT_FEE_PCT = 0.3;
export const MIN_RESERVE_USD = 10_000;
export const MIN_TX_24H = 100;

export const GAP_ASSUMPTIONS = [
  "Pools are modeled as constant-product with half the reserve on each side; concentrated-liquidity pools behave differently.",
  `Fee from the pool name when shown (e.g. "0.05%"), otherwise ${DEFAULT_FEE_PCT}%. Network fees and converting into each pool's quote token are excluded.`,
  "Prices come from the last poll and each pool's last trade; the gap may already be closed. Observed data, not financial advice.",
];

/** Turns provider pools into comparable rows, keeping only liquid, actively traded pools. */
export function toGapPools(mint: string, pools: OnchainPool[]): GapPool[] {
  const id = `solana_${mint}`;
  const rows: GapPool[] = [];
  for (const pool of pools) {
    const a = pool.attributes;
    const isBase = pool.relationships?.base_token?.data.id === id;
    const isQuote = pool.relationships?.quote_token?.data.id === id;
    if (!isBase && !isQuote) continue;
    const priceUsd = Number(isBase ? a.base_token_price_usd : a.quote_token_price_usd);
    const reserveUsd = Number(a.reserve_in_usd);
    const tx24h = (a.transactions?.h24?.buys ?? 0) + (a.transactions?.h24?.sells ?? 0);
    if (!(priceUsd > 0) || !(reserveUsd >= MIN_RESERVE_USD) || tx24h < MIN_TX_24H) continue;
    const name = cleanText(a.name, 60) ?? "unknown pool";
    rows.push({
      address: a.address,
      name,
      dex: cleanText(pool.relationships?.dex?.data.id, 40) ?? "unknown",
      priceUsd,
      reserveUsd,
      tx24h,
      feePct: feeFromName(name),
    });
  }
  return rows.sort((a, b) => a.priceUsd - b.priceUsd);
}

export function feeFromName(name: string): number {
  const match = /(\d+(?:\.\d+)?)%\s*$/.exec(name);
  const fee = match ? Number(match[1]) : Number.NaN;
  return fee > 0 && fee < 10 ? fee : DEFAULT_FEE_PCT;
}

/** Profit in USD from buying with `q` USD in `cheap` and selling the tokens in `dear`. */
export function arbProfit(cheap: GapPool, dear: GapPool, q: number): number {
  const ya = cheap.reserveUsd / 2;
  const xa = ya / cheap.priceUsd;
  const yb = dear.reserveUsd / 2;
  const xb = yb / dear.priceUsd;
  const inA = q * (1 - cheap.feePct / 100);
  const tokens = (xa * inA) / (ya + inA);
  const inB = tokens * (1 - dear.feePct / 100);
  return (yb * inB) / (xb + inB) - q;
}

/** Best opportunity across the cheapest and dearest pools, or null with fewer than two pools. */
export function findGap(pools: GapPool[]): GapOpportunity | null {
  const cheap = pools[0];
  const dear = pools.at(-1);
  if (!cheap || !dear || pools.length < 2 || cheap.address === dear.address) return null;

  const grossGapPct = (dear.priceUsd / cheap.priceUsd - 1) * 100;
  // Gap left after paying both fees on an infinitesimal trade: positive means a profitable size exists.
  const netGapPct =
    ((dear.priceUsd * (1 - dear.feePct / 100) * (1 - cheap.feePct / 100)) / cheap.priceUsd - 1) *
    100;

  let sizeUsd = 0;
  let profitUsd = 0;
  if (netGapPct > 0) {
    // Profit is concave in size, so a ternary search finds the maximum.
    let lo = 0;
    let hi = cheap.reserveUsd / 2;
    for (let i = 0; i < 100; i++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (arbProfit(cheap, dear, m1) < arbProfit(cheap, dear, m2)) lo = m1;
      else hi = m2;
    }
    sizeUsd = (lo + hi) / 2;
    profitUsd = arbProfit(cheap, dear, sizeUsd);
  }

  return {
    buy: cheap,
    sell: dear,
    grossGapPct: round(grossGapPct, 3),
    netGapPct: round(netGapPct, 3),
    profitable: profitUsd > 0.01,
    sizeUsd: round(sizeUsd, 2),
    profitUsd: round(Math.max(profitUsd, 0), 2),
  };
}

export interface GapThreshold {
  /** Gap left after both fees, in percent. */
  minNetGapPct: number;
  /** Modeled profit at the best size, in USD. */
  minProfitUsd: number;
}

export function passesGapThreshold(best: GapOpportunity | null, t: GapThreshold): boolean {
  return (
    best !== null &&
    best.profitable &&
    best.netGapPct >= t.minNetGapPct &&
    best.profitUsd >= t.minProfitUsd
  );
}

/** Alert text for a gap that just crossed the threshold. Observed facts, no instruction to trade. */
export function describeGapAlert(symbol: string, best: GapOpportunity, t: GapThreshold) {
  const fmt = (n: number) => (n >= 1 ? n.toFixed(4) : n.toPrecision(4));
  return {
    severity: best.netGapPct >= t.minNetGapPct * 2 ? ("warning" as const) : ("notice" as const),
    title: `${symbol} gap ${best.grossGapPct.toFixed(2)}% between ${best.buy.dex} and ${best.sell.dex}`,
    body:
      `${symbol} last traded at $${fmt(best.buy.priceUsd)} on ${best.buy.dex} (${best.buy.name}) and ` +
      `$${fmt(best.sell.priceUsd)} on ${best.sell.dex} (${best.sell.name}). After both fees the gap is ` +
      `${best.netGapPct.toFixed(2)}%; the modeled best size is $${best.sizeUsd.toFixed(2)} for about ` +
      `$${best.profitUsd.toFixed(2)}. Observed at the last scan; it may already be closed.`,
  };
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
