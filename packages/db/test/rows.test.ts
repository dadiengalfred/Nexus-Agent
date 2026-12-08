import { describe, expect, it } from "vitest";
import { InvestigationRow, ObservationRow } from "../src/store.ts";

describe("row parsing", () => {
  it("converts postgres numeric strings and dates at the boundary", () => {
    const row = ObservationRow.parse({
      mint: "M",
      price_usd: "0.0000019345",
      liquidity_usd: "1300000.5",
      volume_24h_usd: null,
      market_cap_usd: "not-a-number",
      fdv_usd: 5,
      fetched_at: new Date("2026-12-08T12:00:00Z"),
    });
    expect(row).toEqual({
      mint: "M",
      price_usd: 0.0000019345,
      liquidity_usd: 1300000.5,
      volume_24h_usd: null,
      market_cap_usd: null,
      fdv_usd: 5,
      fetched_at: "2026-12-08T12:00:00.000Z",
    });
  });

  it("turns int8 ids into numbers and rejects unknown statuses", () => {
    const base = {
      id: "42",
      status: "published",
      trigger: "manual",
      mint: "M",
      symbol: "S",
      phase: null,
      risk_score: 10,
      insight: null,
      metrics: null,
      tool_trace: [],
      assessment_hash: null,
      model: null,
      error: null,
      failed_phase: null,
      created_at: new Date("2026-12-08T12:00:00Z"),
      started_at: null,
      finished_at: null,
      duration_ms: null,
    };
    expect(InvestigationRow.parse(base).id).toBe(42);
    expect(InvestigationRow.safeParse({ ...base, status: "done" }).success).toBe(false);
  });
});
