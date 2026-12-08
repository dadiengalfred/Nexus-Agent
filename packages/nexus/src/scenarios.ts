import type { ScenarioResult, ScenarioSet } from "@repo/contracts";

/**
 * Deterministic "what if concentrated holders sell" stress model.
 *
 * All DEX liquidity for the token is treated as one constant-product (x·y = k) pool with half its
 * USD value on the token side. A scenario sells a fraction `alpha` of the top-10 token accounts'
 * balance into that pool in one go. alpha = 0 is the no-response baseline.
 *
 * This is a conditional model, not a forecast: real pools are fragmented, routed, use concentrated
 * liquidity, and get arbitraged. Every result carries those assumptions.
 */
export interface ScenarioInputs {
  priceUsd: number;
  liquidityUsd: number;
  /** Raw integer balance of the top-10 token accounts (string, from chain). */
  top10Raw: string;
  decimals: number;
}

export const MODEL_NAME = "constant-product-aggregate-v1";
const SLIPPAGE_REFERENCE = 0.1;

export const SCENARIO_ASSUMPTIONS = [
  "All DEX liquidity is modeled as one constant-product pool, half on the token side.",
  "The sale executes at once, with no routing, arbitrage or new liquidity.",
  "Top token accounts may be pools, exchanges or locked vesting, not independent sellers.",
];

export class ScenarioInputError extends Error {
  override name = "ScenarioInputError";
}

export function runScenarios(
  inputs: ScenarioInputs,
  alphas: readonly number[],
): Omit<ScenarioSet, "evidenceId"> {
  if (!(inputs.priceUsd > 0) || !(inputs.liquidityUsd > 0)) {
    throw new ScenarioInputError("price and DEX liquidity must be positive to model a sale");
  }
  const top10Tokens = rawToTokens(inputs.top10Raw, inputs.decimals);
  const quoteReserve = inputs.liquidityUsd / 2;
  const tokenReserve = quoteReserve / inputs.priceUsd;
  // Sell size that moves price by SLIPPAGE_REFERENCE: (x / (x + d))^2 = 1 - s.
  const absorbableTokens = tokenReserve * (1 / Math.sqrt(1 - SLIPPAGE_REFERENCE) - 1);

  const results: ScenarioResult[] = [...new Set(alphas)]
    .sort((a, b) => a - b)
    .map((alpha) => {
      const sold = top10Tokens * alpha;
      const x2 = tokenReserve + sold;
      const y2 = (tokenReserve * quoteReserve) / x2;
      const priceAfter = y2 / x2;
      return {
        alpha,
        label:
          alpha === 0
            ? "Baseline: no holder response"
            : `Top-10 accounts sell ${round(alpha * 100, 1)}%`,
        soldTokens: round(sold, 6),
        soldUsd: round(sold * inputs.priceUsd, 2),
        // A constant-product price never reaches zero; keep rounding from implying it does.
        priceImpactPct: Math.max(
          round(((priceAfter - inputs.priceUsd) / inputs.priceUsd) * 100, 2),
          alpha > 0 ? -99.99 : 0,
        ),
        priceAfterUsd: priceAfter,
        proceedsUsd: round(quoteReserve - y2, 2),
        liquidityAfterUsd: round(y2 * 2, 2),
      };
    });

  return {
    model: MODEL_NAME,
    priceUsd: inputs.priceUsd,
    liquidityUsd: inputs.liquidityUsd,
    top10Tokens: round(top10Tokens, 6),
    absorbable10PctUsd: round(absorbableTokens * inputs.priceUsd, 2),
    results,
    assumptions: SCENARIO_ASSUMPTIONS,
  };
}

/**
 * Converts a raw integer amount to whole tokens. The integer part is divided in bigint so huge
 * supplies stay exact up to float precision of the result; this is a deliberate conversion for
 * modeling, never stored back as an amount.
 */
export function rawToTokens(raw: string, decimals: number): number {
  const value = BigInt(raw);
  const scale = 10n ** BigInt(decimals);
  return Number(value / scale) + Number(value % scale) / Number(scale);
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
