import { DEFAULT_SETTINGS } from "@repo/contracts";
import type { GapScanRow, NexusStore, ObservationRow, WatchlistItem } from "@repo/db";
import { findGap, toGapPools } from "@repo/nexus";
import type { OnchainPool, OnchainToken } from "@repo/providers";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { type NexusJobDeps, nexusJobs } from "../src/nexus-jobs.ts";

const NOW = new Date("2026-12-08T12:00:00Z");
const JUP: WatchlistItem = {
  mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  symbol: "JUP",
  name: "Jupiter",
};

const token = (price: string): OnchainToken => ({
  id: `solana_${JUP.mint}`,
  type: "token",
  attributes: {
    address: JUP.mint,
    name: "Jupiter",
    symbol: "JUP",
    decimals: 6,
    price_usd: price,
    total_reserve_in_usd: "1000000",
  },
});

interface Extra {
  telegram?: NexusJobDeps["telegram"];
  llmContent?: string | null;
  now?: Date;
}

function setup(
  store: Partial<NexusStore>,
  price = "0.20",
  pools?: OnchainPool[],
  extra: Extra = {},
) {
  const fullStore = {
    listWatchlist: async () => [JUP],
    insertObservations: vi.fn(async () => {}),
    observationsAt: async (): Promise<ObservationRow[]> => [],
    insertEvent: vi.fn(async () => 11),
    enqueue: vi.fn(async () => 5),
    linkEvent: vi.fn(async () => {}),
    msSinceLastCreated: async () => null,
    nextInRotation: async () => JUP,
    claimNext: async () => null,
    failStale: async () => 0,
    insertAlert: vi.fn(async () => 1),
    getSettings: async () => ({
      version: 1,
      updatedAt: NOW.toISOString(),
      settings: DEFAULT_SETTINGS,
    }),
    ...store,
  } as unknown as NexusStore;
  const deps: NexusJobDeps = {
    store: fullStore,
    coingecko: {
      onchainTokensMulti: async () => ({
        data: [token(price)],
        provenance: {
          source: "coingecko",
          endpoint: "multi",
          fetchedAt: NOW.toISOString(),
          observedAt: null,
          isFixture: false,
        },
      }),
      onchainToken: async () => {
        throw new Error("unused");
      },
      onchainTokenPools: async () => {
        if (!pools) throw new Error("pools unavailable");
        return {
          data: pools,
          provenance: {
            source: "coingecko",
            endpoint: "pools",
            fetchedAt: NOW.toISOString(),
            observedAt: null,
            isFixture: false,
          },
        };
      },
    },
    helius: {
      cluster: "mainnet",
      getTokenLargestAccounts: async () => {
        throw new Error("unused");
      },
      getTokenSupply: async () => {
        throw new Error("unused");
      },
    },
    llm: {
      model: "m",
      chat: async () => {
        if (extra.llmContent === undefined) throw new Error("unused");
        return {
          model: "m",
          provider: "test",
          content: extra.llmContent,
          toolCalls: [],
          finishReason: "stop",
          usage: null,
        };
      },
    },
    logger: pino({ level: "silent" }),
    intervalMinutes: 10,
    pollSeconds: 60,
    gapScanSeconds: 120,
    gapThreshold: { minNetGapPct: 1, minProfitUsd: 1 },
    briefHourUtc: 6,
    telegram: extra.telegram ?? null,
    dashboardUrl: "https://nexus.example",
    now: () => extra.now ?? NOW,
  };
  const jobs = Object.fromEntries(nexusJobs(deps).map((j) => [j.name, j]));
  return { jobs, store: fullStore };
}

const signal = new AbortController().signal;

describe("nexus jobs", () => {
  it("polls the watchlist and enqueues a shock investigation once per event", async () => {
    const baseline: ObservationRow = {
      mint: JUP.mint,
      price_usd: 0.25,
      liquidity_usd: 1_000_000,
      volume_24h_usd: null,
      market_cap_usd: null,
      fdv_usd: null,
      fetched_at: new Date(NOW.getTime() - 16 * 60_000).toISOString(),
    };
    const { jobs, store } = setup({ observationsAt: async () => [baseline] }, "0.20");

    await jobs["nexus.poll-markets"]?.run(signal);

    expect(store.insertObservations).toHaveBeenCalledWith([
      expect.objectContaining({ mint: JUP.mint, priceUsd: "0.20" }),
    ]);
    expect(store.insertEvent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "price_drop", changePct: -20 }),
    );
    expect(store.enqueue).toHaveBeenCalledWith("shock", JUP);
    expect(store.linkEvent).toHaveBeenCalledWith(11, 5);
    expect(store.insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "shock",
        severity: "warning",
        title: "JUP price -20.0% in 15 min",
        dedupKey: "shock:11",
      }),
    );
  });

  it("does not enqueue when the event was already recorded for this window", async () => {
    const baseline: ObservationRow = {
      mint: JUP.mint,
      price_usd: 0.25,
      liquidity_usd: 1_000_000,
      volume_24h_usd: null,
      market_cap_usd: null,
      fdv_usd: null,
      fetched_at: new Date(NOW.getTime() - 16 * 60_000).toISOString(),
    };
    const { jobs, store } = setup({
      observationsAt: async () => [baseline],
      insertEvent: vi.fn(async () => null),
    });
    await jobs["nexus.poll-markets"]?.run(signal);
    expect(store.enqueue).not.toHaveBeenCalled();
  });

  it("schedules from the last scheduled run in the database", async () => {
    const recent = setup({ msSinceLastCreated: async () => 5 * 60_000 });
    await recent.jobs["nexus.schedule"]?.run(signal);
    expect(recent.store.enqueue).not.toHaveBeenCalled();

    const due = setup({ msSinceLastCreated: async () => 11 * 60_000 });
    await due.jobs["nexus.schedule"]?.run(signal);
    expect(due.store.enqueue).toHaveBeenCalledWith("scheduled", JUP);

    const first = setup({ msSinceLastCreated: async () => null });
    await first.jobs["nexus.schedule"]?.run(signal);
    expect(first.store.enqueue).toHaveBeenCalledWith("scheduled", JUP);
  });

  it("ignores the worker's own clock when deciding a run is due", async () => {
    // Worker clock an hour ahead of the database: DB-measured elapsed time still says 5 min.
    const skewed = setup({ msSinceLastCreated: async () => 5 * 60_000 }, "0.20", undefined, {
      now: new Date(NOW.getTime() + 3_600_000),
    });
    await skewed.jobs["nexus.schedule"]?.run(signal);
    expect(skewed.store.enqueue).not.toHaveBeenCalled();
  });

  const pool = (address: string, price: string): OnchainPool => ({
    id: `solana_${address}`,
    type: "pool",
    attributes: {
      address,
      name: "JUP / USDC",
      reserve_in_usd: "500000",
      base_token_price_usd: price,
      transactions: { h24: { buys: 200, sells: 200 } },
    },
    relationships: { base_token: { data: { id: `solana_${JUP.mint}` } } },
  });
  const wideGap = [pool("A", "0.20"), pool("B", "0.21")];

  it("scans pools for price gaps and skips tokens whose scan fails", async () => {
    const insertGapScans = vi.fn(async () => {});
    const insertAlert = vi.fn(async () => 1);
    const { jobs } = setup(
      { insertGapScans, insertAlert, latestGapScans: async () => [] },
      "0.20",
      wideGap,
    );
    await jobs["nexus.scan-gaps"]?.run(signal);
    expect(insertGapScans).toHaveBeenCalledWith([
      expect.objectContaining({
        mint: JUP.mint,
        poolsScanned: 2,
        best: expect.objectContaining({ profitable: true, grossGapPct: 5 }),
      }),
    ]);

    const failing = vi.fn(async () => {});
    const broken = setup({ insertGapScans: failing, latestGapScans: async () => [] });
    await broken.jobs["nexus.scan-gaps"]?.run(signal);
    expect(failing).toHaveBeenCalledWith([]);
  });

  it("alerts once when a gap crosses the threshold, not while it stays open", async () => {
    const insertAlert = vi.fn(async () => 1);
    const first = setup(
      { insertGapScans: async () => {}, insertAlert, latestGapScans: async () => [] },
      "0.20",
      wideGap,
    );
    await first.jobs["nexus.scan-gaps"]?.run(signal);
    expect(insertAlert).toHaveBeenCalledTimes(1);
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "gap",
        mint: JUP.mint,
        symbol: "JUP",
        severity: "warning",
        dedupKey: `gap:${JUP.mint}:${Math.floor(NOW.getTime() / 3_600_000)}`,
      }),
    );

    // The previous scan already passed the threshold: no new alert.
    const pools = toGapPools(JUP.mint, wideGap);
    const previous: GapScanRow = {
      mint: JUP.mint,
      scanned_at: new Date(NOW.getTime() - 120_000).toISOString(),
      pools_scanned: 2,
      pools,
      best: findGap(pools),
      endpoint: "pools",
    };
    const stillOpen = vi.fn(async () => 1);
    const second = setup(
      {
        insertGapScans: async () => {},
        insertAlert: stillOpen,
        latestGapScans: async () => [previous],
      },
      "0.20",
      wideGap,
    );
    await second.jobs["nexus.scan-gaps"]?.run(signal);
    expect(stillOpen).not.toHaveBeenCalled();

    // A gap below fees never alerts.
    const quiet = vi.fn(async () => 1);
    const small = setup(
      { insertGapScans: async () => {}, insertAlert: quiet, latestGapScans: async () => [] },
      "0.20",
      [pool("A", "0.20"), pool("B", "0.2008")],
    );
    await small.jobs["nexus.scan-gaps"]?.run(signal);
    expect(quiet).not.toHaveBeenCalled();
  });

  const alertRow = (id: number) => ({
    id,
    kind: "gap" as const,
    severity: "notice" as const,
    mint: JUP.mint,
    symbol: "JUP",
    title: "JUP gap <1%> & more",
    body: "Observed.",
    data: {},
    created_at: NOW.toISOString(),
  });

  it("delivers pending alerts to Telegram, escaping text, and stops on the first failure", async () => {
    const sendHtml = vi.fn(async (_html: string) => 1);
    const markDelivered = vi.fn(async () => {});
    const markDeliveryFailed = vi.fn(async () => {});
    const { jobs } = setup(
      {
        pendingDeliveries: async () => [alertRow(1), alertRow(2)],
        markDelivered,
        markDeliveryFailed,
      },
      "0.20",
      undefined,
      { telegram: { sendHtml } },
    );
    await jobs["nexus.deliver-alerts"]?.run(signal);
    expect(markDelivered.mock.calls).toEqual([[1], [2]]);
    expect(sendHtml.mock.calls[0]?.[0]).toContain("<b>JUP gap &lt;1%&gt; &amp; more</b>");
    expect(sendHtml.mock.calls[0]?.[0]).toContain('href="https://nexus.example"');

    const failingSend = vi.fn(async () => {
      throw new Error("telegram responded 429");
    });
    const failed = vi.fn(async () => {});
    const broken = setup(
      {
        pendingDeliveries: async () => [alertRow(1), alertRow(2)],
        markDelivered: vi.fn(async () => {}),
        markDeliveryFailed: failed,
      },
      "0.20",
      undefined,
      { telegram: { sendHtml: failingSend } },
    );
    await broken.jobs["nexus.deliver-alerts"]?.run(signal);
    expect(failingSend).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(1, "telegram responded 429");
  });

  it("does nothing outbound when Telegram is not configured", async () => {
    const pendingDeliveries = vi.fn(async () => []);
    const { jobs } = setup({ pendingDeliveries });
    await jobs["nexus.deliver-alerts"]?.run(signal);
    expect(pendingDeliveries).not.toHaveBeenCalled();
  });

  type InsertAlert = NexusStore["insertAlert"];
  const briefStore = (insertAlert: InsertAlert, exists = false) => ({
    hasAlert: async () => exists,
    listRuns: async () => [],
    observationsSince: async () => [],
    latestGapScans: async () => [],
    gapPointsSince: async () => [],
    listAlerts: async () => [],
    insertAlert,
  });

  it("publishes one morning brief a day after the configured hour", async () => {
    const early = vi.fn<InsertAlert>(async () => 1);
    await setup(briefStore(early), "0.20", undefined, {
      now: new Date("2026-12-08T05:59:00Z"),
    }).jobs["nexus.morning-brief"]?.run(signal);
    expect(early).not.toHaveBeenCalled();

    const done = vi.fn<InsertAlert>(async () => 1);
    await setup(briefStore(done, true)).jobs["nexus.morning-brief"]?.run(signal);
    expect(done).not.toHaveBeenCalled();

    const insertAlert = vi.fn<InsertAlert>(async () => 1);
    await setup(briefStore(insertAlert), "0.20", undefined, {
      llmContent: "A quiet day: 0 investigations ran.",
    }).jobs["nexus.morning-brief"]?.run(signal);
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "brief",
        severity: "info",
        title: "Morning brief · 8 Dec",
        dedupKey: "brief:2026-12-08",
        body: expect.stringContaining("A quiet day: 0 investigations ran."),
      }),
    );
  });

  it("ships the brief without an intro when the model invents numbers", async () => {
    const insertAlert = vi.fn<InsertAlert>(async () => 1);
    await setup(briefStore(insertAlert), "0.20", undefined, {
      llmContent: "JUP jumped 42% overnight.",
    }).jobs["nexus.morning-brief"]?.run(signal);
    const brief = insertAlert.mock.calls[0]?.[0];
    expect(brief?.data.intro).toBeNull();
    expect(brief?.body).not.toContain("42%");
    expect(brief?.body).toContain("Investigations (24h): 0 run");
  });
});
