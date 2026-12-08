import { z } from "zod";

/**
 * Tunable numbers behind the risk score, risk levels, shock detector, stress scenarios and risk
 * alerts. The live copy is the `nexus_settings` row in Postgres, served by `/v1/settings`; the
 * worker reads it before each job. Every value here is a documented default, not a fitted one.
 */

export const RiskLevel = z.enum(["LOW", "MEDIUM", "HIGH"]);
export type RiskLevel = z.infer<typeof RiskLevel>;

export const RiskBand = z.object({
  level: RiskLevel,
  min: z.number().int(),
  max: z.number().int(),
});
export type RiskBand = z.infer<typeof RiskBand>;

/** Input value that scores 0 points (`from`) and the one that scores full points (`to`). */
const ScoreRange = z
  .object({ from: z.number().finite(), to: z.number().finite() })
  .refine((r) => r.from !== r.to, "from and to must differ");

const Weight = z.number().min(0).max(100);

export const RiskModelSettings = z
  .object({
    weights: z.object({
      concentration: Weight,
      liquidity: Weight,
      volatility: Weight,
      sellPressure: Weight,
      turnover: Weight,
    }),
    ranges: z.object({
      /** Top-10 account share of supply, %. */
      concentration: ScoreRange,
      /** DEX liquidity as % of market cap, compared on a log scale (both ends > 0). */
      liquidity: ScoreRange.refine((r) => r.from > 0 && r.to > 0, "liquidity range must be > 0"),
      /** Size of the 24h price move in the top pool, %. */
      volatility: ScoreRange,
      /** Sells as % of 24h trades. */
      sellPressure: ScoreRange,
      /** 24h volume divided by DEX liquidity. */
      turnover: ScoreRange,
    }),
    /** A rally counts this fraction of an equal fall: the model is about downside exposure. */
    riseWeight: z.number().min(0).max(1),
    /** Fewer trades than this and sell share is treated as missing data. */
    minTradesForSellPressure: z.number().int().min(0),
    /** Below this share of model points backed by data, the agent abstains. */
    minCoverage: z.number().min(0).max(1),
  })
  .refine(
    (r) => Object.values(r.weights).some((w) => w > 0),
    "at least one weight must be above 0",
  );
export type RiskModelSettings = z.infer<typeof RiskModelSettings>;

export const NexusSettings = z.object({
  risk: RiskModelSettings,
  bands: z
    .object({
      mediumFrom: z.number().int().min(1).max(99),
      highFrom: z.number().int().min(2).max(100),
    })
    .refine((b) => b.mediumFrom < b.highFrom, "mediumFrom must be below highFrom"),
  detector: z.object({
    windowMinutes: z.number().int().min(1).max(1440),
    priceDropPct: z.number().positive().max(100),
    liquidityDropPct: z.number().positive().max(100),
    /** Baselines older than window + this are stale and skipped rather than compared. */
    maxBaselineSkewMinutes: z.number().int().min(0).max(1440),
  }),
  scenarios: z.object({
    /** Fractions of the top-10 balance sold in the mandatory set; 0 is the no-response baseline. */
    alphas: z
      .array(z.number().min(0).max(1))
      .min(2)
      .max(5)
      .refine((a) => a.includes(0), "alphas must include the 0 baseline"),
  }),
  alerts: z.object({
    /** A score rise of at least this many points between runs raises a risk alert. */
    riskJumpPoints: z.number().int().min(1).max(100),
  }),
});
export type NexusSettings = z.infer<typeof NexusSettings>;

/** Seed values; the migration writes the same numbers into `nexus_settings`. */
export const DEFAULT_SETTINGS: NexusSettings = {
  risk: {
    weights: { concentration: 30, liquidity: 25, volatility: 20, sellPressure: 15, turnover: 10 },
    ranges: {
      concentration: { from: 20, to: 80 },
      liquidity: { from: 5, to: 0.2 },
      volatility: { from: 0, to: 25 },
      sellPressure: { from: 50, to: 75 },
      turnover: { from: 1, to: 10 },
    },
    riseWeight: 0.5,
    minTradesForSellPressure: 20,
    minCoverage: 0.5,
  },
  bands: { mediumFrom: 30, highFrom: 60 },
  detector: {
    windowMinutes: 15,
    priceDropPct: 15,
    liquidityDropPct: 25,
    maxBaselineSkewMinutes: 10,
  },
  scenarios: { alphas: [0, 0.1, 0.3] },
  alerts: { riskJumpPoints: 15 },
};

export const SettingsRecord = z.object({
  version: z.number().int().min(1),
  updatedAt: z.iso.datetime(),
  settings: NexusSettings,
  /** Derived from `settings.bands`, so clients never redo the arithmetic. */
  riskBands: z.array(RiskBand),
});
export type SettingsRecord = z.infer<typeof SettingsRecord>;

/** PUT /v1/settings body: the full new settings plus the version they were edited from. */
export const SettingsUpdate = z.object({
  version: z.number().int().min(1),
  settings: NexusSettings,
});
export type SettingsUpdate = z.infer<typeof SettingsUpdate>;

export function riskBandsOf(bands: NexusSettings["bands"]): RiskBand[] {
  return [
    { level: "LOW", min: 0, max: bands.mediumFrom - 1 },
    { level: "MEDIUM", min: bands.mediumFrom, max: bands.highFrom - 1 },
    { level: "HIGH", min: bands.highFrom, max: 100 },
  ];
}

export function riskLevelOf(score: number, bands: readonly RiskBand[]): RiskLevel {
  return bands.find((b) => score <= b.max)?.level ?? "HIGH";
}
