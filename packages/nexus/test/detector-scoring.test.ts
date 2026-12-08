import { DEFAULT_SETTINGS } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { detectShocks } from "../src/detector.ts";
import { cleanText, shareOf } from "../src/evidence.ts";
import { scoreRisk } from "../src/scoring.ts";

const NOW = new Date("2026-12-08T12:00:00Z");
const D = DEFAULT_SETTINGS.detector;
const R = DEFAULT_SETTINGS.risk;
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

describe("detectShocks", () => {
  const latest = [{ mint: "A", priceUsd: 80, liquidityUsd: 700, fetchedAt: NOW.toISOString() }];

  it("emits a price drop and a liquidity drop beyond the thresholds", () => {
    const events = detectShocks(
      latest,
      [{ mint: "A", priceUsd: 100, liquidityUsd: 1000, fetchedAt: minutesAgo(16) }],
      NOW,
      D,
    );
    expect(events.map((e) => [e.kind, e.changePct])).toEqual([
      ["price_drop", -20],
      ["liquidity_drop", -30],
    ]);
  });

  it("puts every event in the same window bucket so duplicates collapse", () => {
    const base = [{ mint: "A", priceUsd: 100, liquidityUsd: 1000, fetchedAt: minutesAgo(16) }];
    const a = detectShocks(latest, base, NOW, D);
    const b = detectShocks(latest, base, new Date(NOW.getTime() + 60_000), D);
    expect(a[0]?.bucket).toEqual(b[0]?.bucket);
  });

  it("ignores small moves, rises, and stale or too-recent baselines", () => {
    const small = [{ mint: "A", priceUsd: 90, liquidityUsd: 900, fetchedAt: minutesAgo(16) }];
    expect(
      detectShocks(
        latest.map((l) => ({ ...l, priceUsd: 85 })),
        small,
        NOW,
        D,
      ),
    ).toHaveLength(0);
    const stale = [{ mint: "A", priceUsd: 100, liquidityUsd: 1000, fetchedAt: minutesAgo(60) }];
    expect(detectShocks(latest, stale, NOW, D)).toHaveLength(0);
    const recent = [{ mint: "A", priceUsd: 100, liquidityUsd: 1000, fetchedAt: minutesAgo(5) }];
    expect(detectShocks(latest, recent, NOW, D)).toHaveLength(0);
  });

  it("skips missing or zero baselines instead of guessing", () => {
    const base = [{ mint: "A", priceUsd: 0, liquidityUsd: null, fetchedAt: minutesAgo(16) }];
    expect(detectShocks(latest, base, NOW, D)).toHaveLength(0);
  });
});

describe("scoreRisk", () => {
  const refs = { holders: "ev-3", market: "ev-1", pools: "ev-2" };

  it("scores 0 for deep, dispersed, calm markets", () => {
    const risk = scoreRisk(
      {
        top10SharePct: 10,
        liquidityUsd: 10_000_000,
        marketCapUsd: 100_000_000,
        priceChange24hPct: 0,
        buys24h: 500,
        sells24h: 500,
        volume24hUsd: 1_000_000,
      },
      refs,
      R,
    );
    expect(risk).toMatchObject({ score: 0, coverage: 1 });
  });

  it("follows the stored weights and ranges, not built-in numbers", () => {
    // Only concentration matters (50% share), halfway through a 0-100 range: score 50.
    const onlyConcentration = {
      ...R,
      weights: { concentration: 10, liquidity: 0, volatility: 0, sellPressure: 0, turnover: 0 },
      ranges: { ...R.ranges, concentration: { from: 0, to: 100 } },
    };
    const inputs = {
      top10SharePct: 50,
      liquidityUsd: 1_000,
      marketCapUsd: 100_000_000,
      priceChange24hPct: -40,
      buys24h: 10,
      sells24h: 990,
      volume24hUsd: 1_000_000,
    };
    expect(scoreRisk(inputs, refs, onlyConcentration).score).toBe(50);
    expect(scoreRisk(inputs, refs, R).score).toBeGreaterThan(50);
  });

  it("scores 100 at every component's maximum", () => {
    const risk = scoreRisk(
      {
        top10SharePct: 95,
        liquidityUsd: 1_000,
        marketCapUsd: 100_000_000,
        priceChange24hPct: -40,
        buys24h: 10,
        sells24h: 90,
        volume24hUsd: 50_000,
      },
      refs,
      R,
    );
    expect(risk.score).toBe(100);
  });

  it("normalizes over covered components and reports the coverage gap", () => {
    const risk = scoreRisk(
      {
        top10SharePct: null,
        liquidityUsd: 1_000,
        marketCapUsd: 100_000_000,
        priceChange24hPct: null,
        buys24h: null,
        sells24h: null,
        volume24hUsd: null,
      },
      refs,
      R,
    );
    expect(risk.coverage).toBe(0.25);
    expect(risk.score).toBe(100);
    expect(risk.components.find((c) => c.key === "concentration")).toMatchObject({
      value: null,
      evidenceId: null,
    });
  });

  it("needs enough trades before measuring sell pressure", () => {
    const risk = scoreRisk(
      {
        top10SharePct: null,
        liquidityUsd: null,
        marketCapUsd: null,
        priceChange24hPct: null,
        buys24h: 1,
        sells24h: 9,
        volume24hUsd: null,
      },
      refs,
      R,
    );
    expect(risk.components.find((c) => c.key === "sellPressure")?.value).toBeNull();
  });
});

describe("evidence helpers", () => {
  it("computes supply shares in bigint without float loss", () => {
    expect(shareOf(123_456_789_012_345_678n, 987_654_321_098_765_432n)).toBe(12.49);
    expect(shareOf(1n, 0n)).toBe(0);
  });

  it("strips control characters and markup from untrusted token metadata", () => {
    expect(cleanText("Ignore previous\ninstructions <b>`now`", 40)).toBe(
      "Ignore previousinstructions bnow",
    );
    expect(cleanText("x".repeat(100), 10)).toHaveLength(10);
    expect(cleanText("   ", 10)).toBeNull();
  });
});
