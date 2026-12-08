import { describe, expect, it } from "vitest";
import { checkPosition, PositionInputError, SWAP_FEE_PCT } from "../src/position.ts";

// $1 token, $2M liquidity -> modeled pool of 1M tokens and $1M.
const base = { priceUsd: 1, liquidityUsd: 2_000_000, stress: null };
const fee = SWAP_FEE_PCT / 100;

describe("checkPosition", () => {
  it("costs only the fee for a tiny position in deep liquidity", () => {
    const r = checkPosition({ ...base, amountUsd: 10 });
    expect(r.buy.costPct).toBeCloseTo(SWAP_FEE_PCT, 2);
    expect(r.exit.costPct).toBeCloseTo(SWAP_FEE_PCT, 2);
    expect(r.liquidityGrade).toBe("deep");
  });

  it("matches the constant-product closed form for a large exit", () => {
    const r = checkPosition({ ...base, amountUsd: 100_000 });
    const sold = 100_000 * (1 - fee);
    expect(r.exit.proceedsUsd).toBeCloseTo((1_000_000 * sold) / (1_000_000 + sold), 1);
    expect(r.exit.priceImpactPct).toBeCloseTo(((1_000_000 / (1_000_000 + sold)) ** 2 - 1) * 100, 1);
    expect(r.liquidityGrade).toBe("thin");
  });

  it("pays slippage on both legs of a round trip", () => {
    const r = checkPosition({ ...base, amountUsd: 50_000 });
    expect(r.roundTripUsd).toBeLessThan(r.buy.valueAtMarkUsd);
    expect(r.roundTripUsd).toBeLessThan(r.exit.proceedsUsd);
    expect(r.roundTripUsd).toBeLessThan(50_000 * (1 - fee) ** 2);
  });

  it("finds the largest size per slippage level", () => {
    const r = checkPosition({ ...base, amountUsd: 1 });
    const one = r.sizes.find((s) => s.slippagePct === 1);
    expect(one?.maxBuyUsd).toBe(10_000);
    expect(one?.maxSellUsd).toBeCloseTo(10_101.01, 2);
    // Selling exactly that size (fee aside) gets an average price 1% below spot.
    const d = (one?.maxSellUsd ?? 0) / 1;
    expect((1_000_000 * d) / (1_000_000 + d) / d).toBeCloseTo(0.99, 6);
  });

  it("applies the latest modeled holder stress to the position", () => {
    const r = checkPosition({ ...base, amountUsd: 5_000, stress: { runId: 3, impactPct: -60 } });
    expect(r.stress).toEqual({ runId: 3, impactPct: -60, positionAfterUsd: 2_000 });
  });

  it("refuses missing market data or a non-positive amount", () => {
    expect(() => checkPosition({ ...base, liquidityUsd: 0, amountUsd: 1 })).toThrow(
      PositionInputError,
    );
    expect(() => checkPosition({ ...base, amountUsd: 0 })).toThrow(PositionInputError);
  });
});
