import { DEFAULT_SETTINGS } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { rawToTokens, runScenarios, ScenarioInputError } from "../src/scenarios.ts";

// $1 token, $2M liquidity -> 1M tokens and $1M quote in the modeled pool.
const inputs = { priceUsd: 1, liquidityUsd: 2_000_000, top10Raw: "1000000000000", decimals: 6 };

describe("runScenarios", () => {
  it("keeps the baseline at zero impact and grows impact with the sell fraction", () => {
    const set = runScenarios(inputs, DEFAULT_SETTINGS.scenarios.alphas);
    expect(set.top10Tokens).toBe(1_000_000);
    expect(set.results.map((r) => r.alpha)).toEqual([0, 0.1, 0.3]);
    expect(set.results[0]).toMatchObject({ priceImpactPct: 0, soldUsd: 0, proceedsUsd: 0 });
    const impacts = set.results.map((r) => r.priceImpactPct);
    expect(impacts[1]).toBeLessThan(0);
    expect(impacts[2]).toBeLessThan(impacts[1] ?? 0);
  });

  it("matches the constant-product closed form", () => {
    const [result] = runScenarios(inputs, [0.3]).results;
    // Selling 300k into a 1M-token pool: impact = (1M / 1.3M)^2 - 1.
    expect(result?.priceImpactPct).toBeCloseTo(((1 / 1.3) ** 2 - 1) * 100, 2);
    expect(result?.proceedsUsd).toBeCloseTo(1_000_000 - 1_000_000 / 1.3, 0);
  });

  it("reports the USD sell size that moves price 10%", () => {
    const set = runScenarios(inputs, [0]);
    const tokens = set.absorbable10PctUsd / inputs.priceUsd;
    expect(((1_000_000 / (1_000_000 + tokens)) ** 2 - 1) * 100).toBeCloseTo(-10, 3);
  });

  it("never reports a full -100% loss", () => {
    const [result] = runScenarios({ ...inputs, top10Raw: "1000000000000000000" }, [1]).results;
    expect(result?.priceImpactPct).toBe(-99.99);
  });

  it("deduplicates and sorts requested fractions", () => {
    const set = runScenarios(inputs, [0.5, 0, 0.5]);
    expect(set.results.map((r) => r.alpha)).toEqual([0, 0.5]);
  });

  it("refuses to model without price or liquidity", () => {
    expect(() => runScenarios({ ...inputs, liquidityUsd: 0 }, [0])).toThrow(ScenarioInputError);
    expect(() => runScenarios({ ...inputs, priceUsd: Number.NaN }, [0])).toThrow(
      ScenarioInputError,
    );
  });
});

describe("rawToTokens", () => {
  it("converts raw integer strings without losing the fractional part", () => {
    expect(rawToTokens("1234567", 6)).toBeCloseTo(1.234567, 9);
    expect(rawToTokens("0", 9)).toBe(0);
    // Larger than Number.MAX_SAFE_INTEGER as a raw amount.
    expect(rawToTokens("99999999999999999999", 9)).toBeCloseTo(99_999_999_999.99998, 3);
  });
});
