import type { GapPool } from "@repo/contracts";
import type { OnchainPool } from "@repo/providers";
import { describe, expect, it } from "vitest";
import {
  arbProfit,
  describeGapAlert,
  feeFromName,
  findGap,
  passesGapThreshold,
  toGapPools,
} from "../src/gaps.ts";

const MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

const gapPool = (address: string, priceUsd: number, over: Partial<GapPool> = {}): GapPool => ({
  address,
  name: "JUP / USDC",
  dex: "orca",
  priceUsd,
  reserveUsd: 1_000_000,
  tx24h: 500,
  feePct: 0.3,
  ...over,
});

const raw = (
  address: string,
  over: {
    name?: string;
    base?: string;
    quote?: string;
    price?: string;
    reserve?: string;
    tx?: number;
  },
): OnchainPool => ({
  id: `solana_${address}`,
  type: "pool",
  attributes: {
    address,
    name: over.name ?? "JUP / USDC",
    reserve_in_usd: over.reserve ?? "100000",
    base_token_price_usd: (over.base ?? MINT) === MINT ? (over.price ?? "0.2") : "1",
    quote_token_price_usd: over.quote === MINT ? (over.price ?? "0.2") : "1",
    transactions: { h24: { buys: (over.tx ?? 400) / 2, sells: (over.tx ?? 400) / 2 } },
  },
  relationships: {
    base_token: { data: { id: `solana_${over.base ?? MINT}` } },
    quote_token: { data: { id: `solana_${over.quote ?? "USDC"}` } },
    dex: { data: { id: "meteora" } },
  },
});

describe("toGapPools", () => {
  it("reads the token's price whichever side of the pool it is on", () => {
    const pools = toGapPools(MINT, [
      raw("A", { price: "0.21" }),
      raw("B", { base: "MET", quote: MINT, price: "0.19" }),
    ]);
    expect(pools.map((p) => [p.address, p.priceUsd])).toEqual([
      ["B", 0.19],
      ["A", 0.21],
    ]);
  });

  it("drops thin, inactive and unrelated pools", () => {
    const pools = toGapPools(MINT, [
      raw("thin", { reserve: "5000" }),
      raw("quiet", { tx: 20 }),
      raw("other", { base: "X", quote: "Y" }),
      raw("ok", {}),
    ]);
    expect(pools.map((p) => p.address)).toEqual(["ok"]);
  });
});

describe("feeFromName", () => {
  it("uses the fee tier in the pool name, else the default", () => {
    expect(feeFromName("JUP / SOL 0.05%")).toBe(0.05);
    expect(feeFromName("Bonk / SOL 0.25%")).toBe(0.25);
    expect(feeFromName("JUP / SOL")).toBe(0.3);
  });
});

describe("findGap", () => {
  it("sizes a profitable gap at the profit maximum", () => {
    const gap = findGap([gapPool("A", 0.2), gapPool("B", 0.204)]);
    expect(gap?.grossGapPct).toBeCloseTo(2, 3);
    expect(gap?.profitable).toBe(true);
    const size = gap?.sizeUsd ?? 0;
    const cheap = gapPool("A", 0.2);
    const dear = gapPool("B", 0.204);
    expect(gap?.profitUsd).toBeCloseTo(arbProfit(cheap, dear, size), 2);
    // Trading a bit more or less earns less: the size is the maximum.
    expect(arbProfit(cheap, dear, size * 1.2)).toBeLessThan(gap?.profitUsd ?? 0);
    expect(arbProfit(cheap, dear, size * 0.8)).toBeLessThan(gap?.profitUsd ?? 0);
  });

  it("reports a gap smaller than fees as not profitable", () => {
    const gap = findGap([gapPool("A", 0.2), gapPool("B", 0.2008)]);
    expect(gap).toMatchObject({ profitable: false, sizeUsd: 0, profitUsd: 0 });
    expect(gap?.grossGapPct).toBeCloseTo(0.4, 3);
    expect(gap?.netGapPct).toBeLessThan(0);
  });

  it("needs at least two pools", () => {
    expect(findGap([gapPool("A", 0.2)])).toBeNull();
    expect(findGap([])).toBeNull();
  });
});

describe("gap threshold", () => {
  const t = { minNetGapPct: 1, minProfitUsd: 1 };

  it("requires both the net gap and the modeled profit to pass", () => {
    const wide = findGap([gapPool("A", 0.2), gapPool("B", 0.204)]);
    expect(passesGapThreshold(wide, t)).toBe(true);
    expect(passesGapThreshold(wide, { ...t, minNetGapPct: 5 })).toBe(false);
    expect(passesGapThreshold(wide, { ...t, minProfitUsd: 1e9 })).toBe(false);
    expect(passesGapThreshold(findGap([gapPool("A", 0.2), gapPool("B", 0.2008)]), t)).toBe(false);
    expect(passesGapThreshold(null, t)).toBe(false);
  });

  it("describes the gap as an observation, escalating when it is twice the threshold", () => {
    const wide = findGap([gapPool("A", 0.2), gapPool("B", 0.21, { dex: "meteora" })]);
    if (!wide) throw new Error("expected a gap");
    const text = describeGapAlert("JUP", wide, t);
    expect(text.severity).toBe("warning");
    expect(text.title).toBe("JUP gap 5.00% between orca and meteora");
    expect(text.body).toContain("may already be closed");
    expect(text.body).not.toMatch(/\b(buy now|sell now|guarantee)/i);
    expect(describeGapAlert("JUP", wide, { ...t, minNetGapPct: 4 }).severity).toBe("notice");
  });
});
