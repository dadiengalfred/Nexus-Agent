import type { Evidence, Provenance, ScenarioSet } from "@repo/contracts";
import type { CoinGeckoClient, HeliusClient } from "@repo/providers";
import { runScenarios, type ScenarioInputs } from "./scenarios.ts";

export type MarketSource = Pick<CoinGeckoClient, "onchainToken" | "onchainTokenPools">;
export type ChainSource = Pick<
  HeliusClient,
  "getTokenLargestAccounts" | "getTokenSupply" | "cluster"
>;

export interface HistoryPoint {
  priceUsd: number | null;
  liquidityUsd: number | null;
  fetchedAt: string;
}
export type HistorySource = (mint: string, since: Date) => Promise<HistoryPoint[]>;

export interface MarketFacts {
  name: string | null;
  symbol: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
}

export interface PoolFacts {
  address: string;
  name: string;
  dex: string | null;
  reserveUsd: number | null;
  priceChange24hPct: number | null;
  priceChange1hPct: number | null;
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  /** Other token in the pool, when CoinGecko links it. */
  pairedMint: string | null;
}

export interface HolderFacts {
  supplyRaw: string;
  /** Raw integer balance held by the top-10 token accounts. */
  top10Raw: string;
  decimals: number;
  top10SharePct: number;
  topHolderSharePct: number;
  largestAccount: string | null;
  accountsReturned: number;
  slot: number;
}

export interface HistoryFacts {
  points: number;
  changePct: number | null;
  windowHours: number;
}

export interface Collected<T> {
  facts: T;
  evidence: Evidence;
}

const MAX_POOLS = 5;
const HISTORY_HOURS = 24;

export async function collectMarket(
  source: MarketSource,
  mint: string,
  id: string,
  signal?: AbortSignal,
): Promise<Collected<MarketFacts>> {
  const { data, provenance } = await source.onchainToken("solana", mint);
  signal?.throwIfAborted();
  const a = data.attributes;
  const facts: MarketFacts = {
    name: cleanText(a.name, 60),
    symbol: cleanText(a.symbol, 20),
    priceUsd: num(a.price_usd),
    liquidityUsd: num(a.total_reserve_in_usd),
    marketCapUsd: num(a.market_cap_usd) ?? num(a.fdv_usd),
    volume24hUsd: num(a.volume_usd?.h24),
  };
  return {
    facts,
    evidence: {
      id,
      kind: "market",
      mint,
      summary: `price ${usd(facts.priceUsd)}, DEX liquidity ${usd(facts.liquidityUsd)}, market cap ${usd(facts.marketCapUsd)}, 24h volume ${usd(facts.volume24hUsd)}`,
      provenance,
      data: facts,
    },
  };
}

export async function collectPools(
  source: MarketSource,
  mint: string,
  id: string,
  signal?: AbortSignal,
): Promise<Collected<PoolFacts[]>> {
  const { data, provenance } = await source.onchainTokenPools("solana", mint);
  signal?.throwIfAborted();
  const pools: PoolFacts[] = data.slice(0, MAX_POOLS).map((pool) => {
    const a = pool.attributes;
    const base = stripNetwork(pool.relationships?.base_token?.data.id);
    const quote = stripNetwork(pool.relationships?.quote_token?.data.id);
    return {
      address: a.address,
      name: cleanText(a.name, 60) ?? a.address,
      dex: cleanText(pool.relationships?.dex?.data.id ?? null, 40),
      reserveUsd: num(a.reserve_in_usd),
      priceChange24hPct: num(a.price_change_percentage?.h24),
      priceChange1hPct: num(a.price_change_percentage?.h1),
      volume24hUsd: num(a.volume_usd?.h24),
      buys24h: a.transactions?.h24?.buys ?? null,
      sells24h: a.transactions?.h24?.sells ?? null,
      pairedMint: base === mint ? quote : base,
    };
  });
  const top = pools[0];
  const summary = top
    ? `${pools.length} pools; top ${top.name} on ${top.dex ?? "unknown dex"}: reserve ${usd(top.reserveUsd)}, 24h ${pct(top.priceChange24hPct)}, ${top.buys24h ?? "?"} buys / ${top.sells24h ?? "?"} sells`
    : "no pools indexed";
  return { facts: pools, evidence: { id, kind: "pools", mint, summary, provenance, data: pools } };
}

export async function collectHolders(
  source: ChainSource,
  mint: string,
  id: string,
  signal?: AbortSignal,
): Promise<Collected<HolderFacts>> {
  const fetchedAt = new Date().toISOString();
  const [largest, supply] = await Promise.all([
    source.getTokenLargestAccounts(mint, signal),
    source.getTokenSupply(mint, signal),
  ]);
  const total = BigInt(supply.value.amount);
  const amounts = largest.value.map((a) => BigInt(a.amount));
  const top10 = amounts.slice(0, 10).reduce((sum, a) => sum + a, 0n);
  const facts: HolderFacts = {
    supplyRaw: supply.value.amount,
    top10Raw: top10.toString(),
    decimals: supply.value.decimals,
    top10SharePct: shareOf(top10, total),
    topHolderSharePct: shareOf(amounts[0] ?? 0n, total),
    largestAccount: largest.value[0]?.address ?? null,
    accountsReturned: largest.value.length,
    slot: largest.context.slot,
  };
  const provenance: Provenance = {
    source: "helius",
    endpoint: `rpc:getTokenLargestAccounts+getTokenSupply (${source.cluster})`,
    fetchedAt,
    observedAt: null,
    isFixture: false,
  };
  return {
    facts,
    evidence: {
      id,
      kind: "holders",
      mint,
      summary: `top-10 token accounts hold ${facts.top10SharePct.toFixed(2)}% of supply, largest ${facts.topHolderSharePct.toFixed(2)}% (slot ${facts.slot}); accounts may be pools, exchanges or vesting, not single owners`,
      provenance,
      data: { ...facts, accounts: largest.value.slice(0, 10) },
    },
  };
}

export async function collectHistory(
  source: HistorySource,
  mint: string,
  id: string,
  now: Date,
): Promise<Collected<HistoryFacts>> {
  const fetchedAt = now.toISOString();
  const points = await source(mint, new Date(now.getTime() - HISTORY_HOURS * 3_600_000));
  const prices = points.map((p) => p.priceUsd).filter((p): p is number => p !== null);
  const first = prices[0];
  const last = prices.at(-1);
  const facts: HistoryFacts = {
    points: points.length,
    changePct:
      first !== undefined && last !== undefined && first > 0
        ? ((last - first) / first) * 100
        : null,
    windowHours: HISTORY_HOURS,
  };
  return {
    facts,
    evidence: {
      id,
      kind: "history",
      mint,
      summary:
        facts.changePct === null
          ? `${facts.points} Nexus observations in the last ${HISTORY_HOURS}h; not enough to compute a change`
          : `${facts.points} Nexus observations in the last ${HISTORY_HOURS}h; price ${pct(facts.changePct)} over that span`,
      provenance: {
        source: "nexus",
        endpoint: "nexus:market_observations",
        fetchedAt,
        observedAt: null,
        isFixture: false,
      },
      data: { ...facts, series: points.slice(-60) },
    },
  };
}

/** Percentage with two decimals computed in bigint so large supplies don't lose precision. */
export function shareOf(part: bigint, total: bigint): number {
  if (total <= 0n) return 0;
  return Number((part * 10_000n) / total) / 100;
}

/**
 * Token names and symbols come from chain metadata and are untrusted. They are cut short and
 * stripped of control characters so they can't smuggle instructions or break layouts.
 */
export function cleanText(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
  const cleaned = value.replace(/[\u0000-\u001f\u007f`<>]/g, "").trim();
  return cleaned ? cleaned.slice(0, max) : null;
}

function num(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function stripNetwork(id: string | undefined): string | null {
  if (!id) return null;
  return id.startsWith("solana_") ? id.slice("solana_".length) : id;
}

export function usd(n: number | null): string {
  if (n === null) return "n/a";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}

function pct(n: number | null): string {
  if (n === null) return "n/a";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function collectScenarios(
  inputs: ScenarioInputs,
  alphas: readonly number[],
  mint: string,
  id: string,
  now: Date,
): Collected<ScenarioSet> {
  const set: ScenarioSet = { evidenceId: id, ...runScenarios(inputs, alphas) };
  return {
    facts: set,
    evidence: {
      id,
      kind: "scenarios",
      mint,
      summary: `modeled (not observed): ${set.results
        .map((r) => `${Math.round(r.alpha * 100)}% top-10 sell -> ${r.priceImpactPct.toFixed(2)}%`)
        .join(", ")}; ${usd(set.absorbable10PctUsd)} of selling moves price 10%`,
      provenance: {
        source: "nexus",
        endpoint: `model:${set.model}`,
        fetchedAt: now.toISOString(),
        observedAt: null,
        isFixture: false,
      },
      data: set,
    },
  };
}
