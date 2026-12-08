import type { PositionCheck } from "@repo/contracts";

/**
 * Position Check: what a given USD position costs to enter and exit against the token's current
 * DEX liquidity. Separate from investigations; it only reads the latest polled market data.
 *
 * Same aggregate constant-product model as the stress scenarios (half of DEX liquidity on each
 * side), plus a flat swap fee. Facts about liquidity at one moment, not a price forecast.
 */
export interface PositionInputs {
  priceUsd: number;
  liquidityUsd: number;
  amountUsd: number;
  /** Modeled impact of the top-10 accounts selling 30%, from the latest investigation. */
  stress: { runId: number; impactPct: number } | null;
}

export const POSITION_MODEL = "constant-product-aggregate-v1";
export const SWAP_FEE_PCT = 0.3;
const SIZE_LEVELS = [1, 2, 5] as const;

export const POSITION_ASSUMPTIONS = [
  "All DEX liquidity is modeled as one constant-product pool, half on the token side.",
  `A flat ${SWAP_FEE_PCT}% swap fee per trade; real pool fees vary and routers may split orders.`,
  "Liquidity at the last poll; it can change at any moment. Not financial advice.",
];

export class PositionInputError extends Error {
  override name = "PositionInputError";
}

export function checkPosition(inputs: PositionInputs): Omit<PositionCheck, "token" | "market"> {
  const { priceUsd: p, liquidityUsd, amountUsd: a } = inputs;
  if (!(p > 0) || !(liquidityUsd > 0)) {
    throw new PositionInputError("price and DEX liquidity are needed to check a position");
  }
  if (!(a > 0)) throw new PositionInputError("amount must be positive");

  const fee = SWAP_FEE_PCT / 100;
  const y = liquidityUsd / 2;
  const x = y / p;
  const markTokens = a / p;

  // Buy: a USD in (after fee) -> tokens out of the token reserve.
  const buyIn = a * (1 - fee);
  const tokensOut = (x * buyIn) / (y + buyIn);
  const buyValueAtMark = tokensOut * p;

  // Exit: sell a position worth `a` at the current price into today's pool.
  const sellIn = markTokens * (1 - fee);
  const exitProceeds = (y * sellIn) / (x + sellIn);

  const pctOf = (part: number) => round(((part - a) / a) * 100, 2);
  const priceAfterBuy = (y + buyIn) ** 2 / (x * y);
  const priceAfterSell = (x * y) / (x + sellIn) ** 2;

  // Round trip: buy, let arbitrage restore the pool to today's price, then sell the tokens. Selling
  // straight back into the pool you moved would recover your own slippage, which real markets
  // (arbitrage bots) don't allow, so that figure would flatter thin liquidity.
  const backIn = tokensOut * (1 - fee);
  const roundTripUsd = (y * backIn) / (x + backIn);

  // Largest size whose slippage (fee excluded) stays under s: buy a <= y*s, sell a <= y*s/(1-s).
  const sizes = SIZE_LEVELS.map((level) => {
    const s = level / 100;
    return {
      slippagePct: level,
      maxBuyUsd: round(y * s, 2),
      maxSellUsd: round((y * s) / (1 - s), 2),
    };
  });

  const exitCostPct = -pctOf(exitProceeds);
  return {
    amountUsd: a,
    buy: {
      tokensReceived: round(tokensOut, 6),
      valueAtMarkUsd: round(buyValueAtMark, 2),
      costPct: -pctOf(buyValueAtMark),
      priceImpactPct: round((priceAfterBuy / p - 1) * 100, 2),
    },
    exit: {
      proceedsUsd: round(exitProceeds, 2),
      costPct: exitCostPct,
      priceImpactPct: Math.max(round((priceAfterSell / p - 1) * 100, 2), -99.99),
    },
    roundTripUsd: round(roundTripUsd, 2),
    sizes,
    liquidityGrade: exitCostPct < 1 ? "deep" : exitCostPct < 5 ? "moderate" : "thin",
    stress: inputs.stress
      ? {
          runId: inputs.stress.runId,
          impactPct: inputs.stress.impactPct,
          positionAfterUsd: round(a * (1 + inputs.stress.impactPct / 100), 2),
        }
      : null,
    model: POSITION_MODEL,
    feePct: SWAP_FEE_PCT,
    assumptions: POSITION_ASSUMPTIONS,
  };
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
