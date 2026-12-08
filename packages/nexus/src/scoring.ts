import type { RiskComponent, RiskModelSettings } from "@repo/contracts";

/** Inputs measured from CoinGecko and Helius. Null means the data was not available. */
export interface RiskInputs {
  top10SharePct: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  priceChange24hPct: number | null;
  buys24h: number | null;
  sells24h: number | null;
  volume24hUsd: number | null;
}

export interface EvidenceRefs {
  holders: string | null;
  market: string | null;
  pools: string | null;
}

export interface RiskScore {
  score: number;
  /** Share of the model's points backed by real data, 0–1. */
  coverage: number;
  components: RiskComponent[];
}

/**
 * Deterministic structural-risk heuristic (0 = low, 100 = high). The LLM never sets this
 * number; it only explains it. Weights and ranges come from the stored settings
 * (`nexus_settings`), documented defaults rather than fitted values.
 */
export function scoreRisk(
  inputs: RiskInputs,
  refs: EvidenceRefs,
  settings: RiskModelSettings,
): RiskScore {
  const components: RiskComponent[] = [
    concentration(inputs, refs, settings),
    liquidityDepth(inputs, refs, settings),
    volatility(inputs, refs, settings),
    sellPressure(inputs, refs, settings),
    turnover(inputs, refs, settings),
  ];
  const totalMax = components.reduce((sum, c) => sum + c.maxPoints, 0);
  const covered = components.filter((c) => c.value !== null);
  const coveredMax = covered.reduce((sum, c) => sum + c.maxPoints, 0);
  const points = covered.reduce((sum, c) => sum + c.points, 0);
  return {
    score: coveredMax === 0 ? 0 : Math.round((points / coveredMax) * 100),
    coverage: totalMax === 0 ? 0 : round2(coveredMax / totalMax),
    components,
  };
}

function concentration(i: RiskInputs, refs: EvidenceRefs, s: RiskModelSettings): RiskComponent {
  const max = s.weights.concentration;
  const range = s.ranges.concentration;
  return component(
    "concentration",
    "Top-10 account share",
    max,
    refs.holders,
    i.top10SharePct,
    (v) => ({
      value: `${v.toFixed(1)}% of supply`,
      points: lerp(v, range.from, range.to) * max,
    }),
  );
}

function liquidityDepth(i: RiskInputs, refs: EvidenceRefs, s: RiskModelSettings): RiskComponent {
  const max = s.weights.liquidity;
  const range = s.ranges.liquidity;
  const ratio =
    i.liquidityUsd !== null && i.marketCapUsd !== null && i.marketCapUsd > 0
      ? (i.liquidityUsd / i.marketCapUsd) * 100
      : null;
  return component("liquidity", "DEX liquidity / market cap", max, refs.market, ratio, (v) => ({
    value: `${v.toFixed(2)}%`,
    // Log scale: depth matters by orders of magnitude, not linearly.
    points: v <= 0 ? max : lerp(Math.log10(v), Math.log10(range.from), Math.log10(range.to)) * max,
  }));
}

function volatility(i: RiskInputs, refs: EvidenceRefs, s: RiskModelSettings): RiskComponent {
  const max = s.weights.volatility;
  const range = s.ranges.volatility;
  return component(
    "volatility",
    "24h price change (top pool)",
    max,
    refs.pools,
    i.priceChange24hPct,
    (v) => ({
      value: `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`,
      points: lerp(v < 0 ? -v : v * s.riseWeight, range.from, range.to) * max,
    }),
  );
}

function sellPressure(i: RiskInputs, refs: EvidenceRefs, s: RiskModelSettings): RiskComponent {
  const max = s.weights.sellPressure;
  const range = s.ranges.sellPressure;
  const trades = (i.buys24h ?? 0) + (i.sells24h ?? 0);
  const share =
    i.buys24h !== null && i.sells24h !== null && trades >= s.minTradesForSellPressure && trades > 0
      ? (i.sells24h / trades) * 100
      : null;
  return component("sellPressure", "Sell share of 24h trades", max, refs.pools, share, (v) => ({
    value: `${v.toFixed(1)}% of ${trades} trades`,
    points: lerp(v, range.from, range.to) * max,
  }));
}

function turnover(i: RiskInputs, refs: EvidenceRefs, s: RiskModelSettings): RiskComponent {
  const max = s.weights.turnover;
  const range = s.ranges.turnover;
  const ratio =
    i.volume24hUsd !== null && i.liquidityUsd !== null && i.liquidityUsd > 0
      ? i.volume24hUsd / i.liquidityUsd
      : null;
  return component("turnover", "24h volume / liquidity", max, refs.market, ratio, (v) => ({
    value: `${v.toFixed(2)}x`,
    points: lerp(v, range.from, range.to) * max,
  }));
}

function component(
  key: RiskComponent["key"],
  label: string,
  maxPoints: number,
  evidenceId: string | null,
  input: number | null,
  measure: (v: number) => { value: string; points: number },
): RiskComponent {
  if (input === null || !Number.isFinite(input)) {
    return { key, label, value: null, points: 0, maxPoints, evidenceId: null };
  }
  const { value, points } = measure(input);
  return { key, label, value, points: round2(points), maxPoints, evidenceId };
}

/** 0 at `from`, 1 at `to`, clamped; works for falling ranges (`from` > `to`) too. */
function lerp(v: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (v - from) / (to - from)));
}

const round2 = (n: number) => Math.round(n * 100) / 100;
