import {
  AgentStatus,
  Alert,
  DEFAULT_SETTINGS,
  GapReport,
  MarketRow,
  PositionCheck,
  RunDetail,
  RunSummary,
  SettingsRecord,
} from "@repo/contracts";
import type { InvestigationDetailRow, InvestigationRow, WatchlistItem } from "@repo/db";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildApp } from "../src/app.ts";
import type { AuthGate } from "../src/auth.ts";
import type { NexusReadStore } from "../src/nexus-routes.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const JUP: WatchlistItem = {
  mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  symbol: "JUP",
  name: "Jupiter",
};

const row: InvestigationRow = {
  id: 7,
  status: "published",
  trigger: "scheduled",
  mint: JUP.mint,
  symbol: "JUP",
  phase: null,
  risk_score: 42,
  insight: "Thin liquidity.",
  metrics: null,
  tool_trace: [
    {
      tool: "coingecko.onchainToken",
      source: "coingecko",
      phase: "market",
      ok: true,
      durationMs: 300,
      at: "2026-12-08T11:59:00.000Z",
      detail: "ok",
      evidenceId: "ev-1",
      byAgent: false,
    },
    {
      tool: "helius.holderConcentration",
      source: "helius",
      phase: "holders",
      ok: true,
      durationMs: 900,
      at: "2026-12-08T11:59:01.000Z",
      detail: "ok",
      evidenceId: "ev-2",
      byAgent: false,
    },
    {
      tool: "llm.chat",
      source: "llm",
      phase: "analysis",
      ok: true,
      durationMs: 30000,
      at: "2026-12-08T11:59:31.000Z",
      detail: "ok",
      evidenceId: null,
      byAgent: true,
    },
  ],
  assessment_hash: "a".repeat(64),
  model: "test-model",
  error: null,
  failed_phase: null,
  created_at: "2026-12-08T11:58:00.000Z",
  started_at: "2026-12-08T11:58:01.000Z",
  finished_at: "2026-12-08T11:59:40.000Z",
  duration_ms: 99000,
};

const cheapPool = {
  address: "PoolA",
  name: "JUP / USDC",
  dex: "orca",
  priceUsd: 0.2,
  reserveUsd: 400_000,
  tx24h: 900,
  feePct: 0.3,
};
const dearPool = { ...cheapPool, address: "PoolB", dex: "meteora", priceUsd: 0.203 };

function fakeStore(overrides: Partial<NexusReadStore> = {}): NexusReadStore {
  return {
    listRuns: async () => [row],
    getRun: async (id) =>
      id === row.id
        ? ({
            ...row,
            assessment: null,
            evidence: [
              {
                id: "ev-1",
                kind: "market",
                mint: JUP.mint,
                summary: "price $0.20",
                provenance: {
                  source: "coingecko",
                  endpoint: "x",
                  fetchedAt: "2026-12-08T11:59:00.000Z",
                  observedAt: null,
                  isFixture: false,
                },
                data: { secretish: "raw provider payload" },
              },
            ],
          } satisfies InvestigationDetailRow)
        : null,
    activeRun: async () => null,
    countRuns: async () => 1,
    lastCreatedAt: async () => null,
    msSinceLastCreated: async () => null,
    lastPollAt: async () => "2026-12-08T11:59:30.000Z",
    countEvents: async () => 2,
    listWatchlist: async () => [JUP],
    getWatchlistItem: async (mint) => (mint === JUP.mint ? JUP : null),
    nextInRotation: async () => JUP,
    enqueue: async () => 8,
    getSettings: async () => ({
      version: 3,
      updatedAt: "2026-12-08T10:00:00.000Z",
      settings: DEFAULT_SETTINGS,
    }),
    updateSettings: async (settings, version) =>
      version === 3 ? { version: 4, updatedAt: "2026-12-08T12:00:00.000Z", settings } : null,
    traceStats: async () => [
      {
        source: "coingecko",
        calls: 10,
        failures: 1,
        avgLatencyMs: 400,
        tools: ["coingecko.tokenPools"],
      },
    ],
    observationsSince: async () => [
      {
        mint: JUP.mint,
        price_usd: 0.2,
        liquidity_usd: 1e6,
        volume_24h_usd: 5e5,
        market_cap_usd: 6e8,
        fdv_usd: 1e9,
        fetched_at: "2026-12-08T00:00:00.000Z",
      },
      {
        mint: JUP.mint,
        price_usd: 0.18,
        liquidity_usd: 9e5,
        volume_24h_usd: 6e5,
        market_cap_usd: 5.4e8,
        fdv_usd: 9e8,
        fetched_at: "2026-12-08T11:59:00.000Z",
      },
    ],
    lastRiskByMint: async () => new Map([[JUP.mint, 42]]),
    latestObservation: async (mint) =>
      mint === JUP.mint
        ? {
            mint,
            price_usd: 0.2,
            liquidity_usd: 2e6,
            volume_24h_usd: 5e5,
            market_cap_usd: 6e8,
            fdv_usd: 1e9,
            fetched_at: "2026-12-08T11:59:00.000Z",
            source: "coingecko",
            endpoint: "/onchain/networks/solana/tokens/multi",
          }
        : null,
    latestStress: async () => ({ runId: 7, impactPct: -40 }),
    latestGapScans: async () => [
      {
        mint: JUP.mint,
        scanned_at: "2026-12-08T11:58:00.000Z",
        pools_scanned: 20,
        pools: [cheapPool, dearPool],
        best: {
          buy: cheapPool,
          sell: dearPool,
          grossGapPct: 1.5,
          netGapPct: 0.9,
          profitable: true,
          sizeUsd: 1200,
          profitUsd: 4.2,
        },
        endpoint: "onchain/networks/solana/tokens/x/pools",
      },
    ],
    gapPointsSince: async () => [
      { mint: JUP.mint, scanned_at: "2026-12-08T11:56:00.000Z", gross_gap_pct: 0.4, profit_usd: 0 },
      {
        mint: JUP.mint,
        scanned_at: "2026-12-08T11:58:00.000Z",
        gross_gap_pct: 1.5,
        profit_usd: 4.2,
      },
    ],
    listAlerts: async (limit, kind) =>
      [
        {
          id: 3,
          kind: "gap" as const,
          severity: "notice" as const,
          mint: JUP.mint,
          symbol: "JUP",
          title: "JUP gap 1.50% between orca and meteora",
          body: "Observed.",
          data: { profitUsd: 4.2 },
          created_at: "2026-12-08T11:58:00.000Z",
        },
      ]
        .filter((a) => !kind || a.kind === kind)
        .slice(0, limit),
    ...overrides,
  };
}

const ADMIN_TOKEN = "t".repeat(32);

async function setup(store: NexusReadStore = fakeStore(), adminToken: string | null = null) {
  return buildApp({
    logger: pino({ level: "silent" }),
    corsOrigins: ["http://localhost:3000"],
    auth: signedInAdmin,
    coingecko: { ping: async () => ({ gecko_says: "ok" }), plan: "pro" },
    helius: { getSlot: async () => 1, cluster: "mainnet" },
    nexus: {
      store,
      solPrice: async () => 59.5,
      slot: async () => 478_000_000,
      config: {
        intervalMs: 600_000,
        manualCooldownMs: 60_000,
        cluster: "mainnet",
        coingeckoPlan: "pro",
        model: "test-model",
        llmProvider: "integrate.api.nvidia.com",
        fallbackModel: null,
        fallbackProvider: null,
        promptVersion: "nexus-v1",
        adminToken,
      },
      now: () => NOW,
    },
  });
}

describe("nexus routes", () => {
  it("lists runs in the shared contract shape with per-source call counts", async () => {
    const app = await setup();
    const res = await app.inject({ url: "/v1/runs" });
    const runs = z.array(RunSummary).parse(res.json());
    expect(runs[0]?.sourceCalls).toEqual({ coingecko: 1, helius: 1, llm: 1 });
  });

  it("serves run detail without raw provider payloads", async () => {
    const app = await setup();
    const res = await app.inject({ url: "/v1/runs/7" });
    const detail = RunDetail.parse(res.json());
    expect(detail.evidence[0]).not.toHaveProperty("data");
    expect(res.body).not.toContain("raw provider payload");
    expect((await app.inject({ url: "/v1/runs/999" })).statusCode).toBe(404);
    expect((await app.inject({ url: "/v1/runs/abc" })).statusCode).toBe(400);
  });

  it("queues a manual run for the next token in rotation", async () => {
    const enqueue = vi.fn(async () => 8);
    const app = await setup(fakeStore({ enqueue }));
    const res = await app.inject({ method: "POST", url: "/v1/runs", payload: {} });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ id: 8, symbol: "JUP", mint: JUP.mint });
    expect(enqueue).toHaveBeenCalledWith("manual", JUP);
  });

  it("rate limits manual runs and reports when one is already active", async () => {
    const cooling = await setup(
      fakeStore({ msSinceLastCreated: async (t) => (t === "manual" ? 10_000 : null) }),
    );
    const limited = await cooling.inject({ method: "POST", url: "/v1/runs", payload: {} });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBe("50");

    const busy = await setup(fakeStore({ enqueue: async () => null }));
    expect((await busy.inject({ method: "POST", url: "/v1/runs", payload: {} })).statusCode).toBe(
      409,
    );
  });

  it("only accepts watchlist mints", async () => {
    const app = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/v1/runs",
      payload: { mint: "So11111111111111111111111111111111111111112" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("reports agent status and schedules from the last scheduled run", async () => {
    const app = await setup(
      fakeStore({
        lastCreatedAt: async (t) => (t === "scheduled" ? "2026-12-08T11:55:00.000Z" : null),
      }),
    );
    const status = AgentStatus.parse((await app.inject({ url: "/v1/status" })).json());
    expect(status).toMatchObject({
      running: false,
      totalRuns: 1,
      nextScheduledAt: "2026-12-08T12:05:00.000Z",
      eventsDetected: 2,
      solPriceUsd: 59.5,
      services: {
        coingecko: { calls: 10, failures: 1, avgLatencyMs: 400, tools: ["coingecko.tokenPools"] },
        helius: { calls: 0, tools: [] },
      },
      detector: { windowMinutes: 15, priceDropPct: 15, liquidityDropPct: 25 },
    });
    expect(status.riskBands.map((b) => b.level)).toEqual(["LOW", "MEDIUM", "HIGH"]);
    expect(status.tools.map((t) => t.name)).toContain("submit_assessment");
    expect(status.tools.find((t) => t.name === "inspect_holders")?.source).toBe("helius");
    expect(status.settingsVersion).toBe(3);
  });

  it("serves the stored settings with risk bands derived from them", async () => {
    const app = await setup(
      fakeStore({
        getSettings: async () => ({
          version: 3,
          updatedAt: "2026-12-08T10:00:00.000Z",
          settings: { ...DEFAULT_SETTINGS, bands: { mediumFrom: 40, highFrom: 70 } },
        }),
      }),
    );
    const record = SettingsRecord.parse((await app.inject({ url: "/v1/settings" })).json());
    expect(record.version).toBe(3);
    expect(record.riskBands).toEqual([
      { level: "LOW", min: 0, max: 39 },
      { level: "MEDIUM", min: 40, max: 69 },
      { level: "HIGH", min: 70, max: 100 },
    ]);
    const status = AgentStatus.parse((await app.inject({ url: "/v1/status" })).json());
    expect(status.riskBands[1]).toEqual({ level: "MEDIUM", min: 40, max: 69 });
  });

  it("only changes settings with the admin token, valid values and the current version", async () => {
    const changed = {
      ...DEFAULT_SETTINGS,
      risk: {
        ...DEFAULT_SETTINGS.risk,
        weights: { ...DEFAULT_SETTINGS.risk.weights, concentration: 40 },
      },
    };
    const put = (app: Awaited<ReturnType<typeof setup>>, body: unknown, token?: string) =>
      app.inject({
        method: "PUT",
        url: "/v1/settings",
        payload: body as object,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });

    const readOnly = await setup();
    expect((await put(readOnly, { version: 3, settings: changed }, ADMIN_TOKEN)).statusCode).toBe(
      403,
    );

    const app = await setup(fakeStore(), ADMIN_TOKEN);
    expect((await put(app, { version: 3, settings: changed })).statusCode).toBe(401);
    expect((await put(app, { version: 3, settings: changed }, "wrong")).statusCode).toBe(401);
    const bad = { ...changed, bands: { mediumFrom: 70, highFrom: 40 } };
    expect((await put(app, { version: 3, settings: bad }, ADMIN_TOKEN)).statusCode).toBe(400);
    expect((await put(app, { version: 2, settings: changed }, ADMIN_TOKEN)).statusCode).toBe(409);

    const ok = await put(app, { version: 3, settings: changed }, ADMIN_TOKEN);
    expect(ok.statusCode).toBe(200);
    const record = SettingsRecord.parse(ok.json());
    expect(record.version).toBe(4);
    expect(record.settings.risk.weights.concentration).toBe(40);
  });

  it("serves markets with change measured over our own polling history", async () => {
    const app = await setup();
    const markets = z.array(MarketRow).parse((await app.inject({ url: "/v1/markets" })).json());
    expect(markets[0]).toMatchObject({
      symbol: "JUP",
      priceUsd: 0.18,
      lastRiskScore: 42,
      series: [0.2, 0.18],
    });
    expect(markets[0]?.changePct).toBeCloseTo(-10);
  });

  it("checks a position against the latest polled liquidity", async () => {
    const app = await setup();
    const res = await app.inject({
      url: `/v1/position?mint=${JUP.mint}&amountUsd=10000`,
    });
    expect(res.statusCode).toBe(200);
    const check = PositionCheck.parse(res.json());
    expect(check.token.symbol).toBe("JUP");
    expect(check.market).toMatchObject({ priceUsd: 0.2, liquidityUsd: 2e6, stale: false });
    expect(check.market.provenance).toMatchObject({ source: "coingecko", isFixture: false });
    expect(check.exit.proceedsUsd).toBeLessThan(10_000);
    expect(check.stress).toEqual({ runId: 7, impactPct: -40, positionAfterUsd: 6000 });
  });

  it("rejects bad position queries and flags stale data", async () => {
    const app = await setup(
      fakeStore({ latestObservation: async () => null, latestStress: async () => null }),
    );
    expect(
      (await app.inject({ url: `/v1/position?mint=${JUP.mint}&amountUsd=-5` })).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          url: "/v1/position?mint=So11111111111111111111111111111111111111112&amountUsd=5",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ url: `/v1/position?mint=${JUP.mint}&amountUsd=5` })).statusCode,
    ).toBe(503);

    const stale = await setup(
      fakeStore({
        latestObservation: async (mint) => ({
          mint,
          price_usd: 0.2,
          liquidity_usd: 2e6,
          volume_24h_usd: null,
          market_cap_usd: null,
          fdv_usd: null,
          fetched_at: "2026-12-08T11:00:00.000Z",
          source: "coingecko",
          endpoint: "x",
        }),
      }),
    );
    const res = await stale.inject({ url: `/v1/position?mint=${JUP.mint}&amountUsd=100` });
    expect(PositionCheck.parse(res.json()).market.stale).toBe(true);
  });

  it("serves the gap report with tokens that have no scan yet", async () => {
    const app = await setup(
      fakeStore({
        listWatchlist: async () => [
          { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk" },
          JUP,
        ],
      }),
    );
    const report = GapReport.parse((await app.inject({ url: "/v1/gaps" })).json());
    expect(report.rows.map((r) => r.symbol)).toEqual(["JUP", "BONK"]);
    expect(report.rows[0]).toMatchObject({
      poolsScanned: 20,
      series: [0.4, 1.5],
      profitableScans24h: 1,
      scans24h: 2,
    });
    expect(report.rows[1]).toMatchObject({ best: null, scannedAt: null, pools: [] });
    expect(report.provenance).toMatchObject({ source: "coingecko", isFixture: false });
  });

  it("lists alerts, filters by kind and validates the query", async () => {
    const app = await setup();
    const all = z.array(Alert).parse((await app.inject({ url: "/v1/alerts" })).json());
    expect(all[0]).toMatchObject({ id: 3, kind: "gap", symbol: "JUP", data: { profitUsd: 4.2 } });
    const briefs = (await app.inject({ url: "/v1/alerts?kind=brief" })).json();
    expect(briefs).toEqual([]);
    expect((await app.inject({ url: "/v1/alerts?kind=nope" })).statusCode).toBe(400);
  });
});

// These tests cover the routes behind the gate; test/auth.test.ts covers the gate itself.
const signedInAdmin: AuthGate = {
  authenticate: async () => ({ id: "u1", email: "admin@example.com", role: "admin" }),
  signIn: async () => {
    throw new Error("not used");
  },
  refresh: async () => {
    throw new Error("not used");
  },
  signUp: async () => {
    throw new Error("not used");
  },
  changePassword: async () => {
    throw new Error("not used");
  },
};
