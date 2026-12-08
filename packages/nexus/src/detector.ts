import type { NexusSettings } from "@repo/contracts";

export interface PricePoint {
  mint: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fetchedAt: string;
}

/** Window and drop thresholds, from the stored settings (`NexusSettings.detector`). */
export type DetectorConfig = NexusSettings["detector"];

export interface ShockEvent {
  mint: string;
  kind: "price_drop" | "liquidity_drop";
  changePct: number;
  windowMinutes: number;
  /** Start of the window bucket; one event per mint, kind and bucket. */
  bucket: Date;
}

/**
 * Compares each mint's latest observation with its baseline from one window earlier.
 * Thresholds come from the stored settings; they are documented defaults, not tuned values.
 */
export function detectShocks(
  latest: PricePoint[],
  baseline: PricePoint[],
  now: Date,
  config: DetectorConfig,
): ShockEvent[] {
  const windowMs = config.windowMinutes * 60_000;
  const maxAgeMs = windowMs + config.maxBaselineSkewMinutes * 60_000;
  const bucket = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const baselineByMint = new Map(baseline.map((p) => [p.mint, p]));
  const events: ShockEvent[] = [];

  for (const current of latest) {
    const base = baselineByMint.get(current.mint);
    if (!base) continue;
    const age = now.getTime() - new Date(base.fetchedAt).getTime();
    if (age > maxAgeMs || age < windowMs) continue;

    const priceChange = pctChange(base.priceUsd, current.priceUsd);
    if (priceChange !== null && priceChange <= -config.priceDropPct) {
      events.push({
        mint: current.mint,
        kind: "price_drop",
        changePct: round2(priceChange),
        windowMinutes: config.windowMinutes,
        bucket,
      });
    }
    const liquidityChange = pctChange(base.liquidityUsd, current.liquidityUsd);
    if (liquidityChange !== null && liquidityChange <= -config.liquidityDropPct) {
      events.push({
        mint: current.mint,
        kind: "liquidity_drop",
        changePct: round2(liquidityChange),
        windowMinutes: config.windowMinutes,
        bucket,
      });
    }
  }
  return events;
}

export function pctChange(from: number | null, to: number | null): number | null {
  if (from === null || to === null || from <= 0) return null;
  return ((to - from) / from) * 100;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
