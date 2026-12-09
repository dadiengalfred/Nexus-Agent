import { createHash, timingSafeEqual } from "node:crypto";
import {
  type AgentStatus,
  type Alert,
  AlertsQuery,
  type ApiError,
  type GapReport,
  ManualRunRequest,
  type MarketRow,
  type PositionCheck,
  PositionQuery,
  type RunDetail,
  type RunSummary,
  riskBandsOf,
  type ServiceStats,
  type SettingsRecord,
  SettingsUpdate,
  type SourceCalls,
  type ToolTraceEntry,
} from "@repo/contracts";
import type { InvestigationRow, NexusStore } from "@repo/db";
import {
  AGENT_TOOLS,
  checkPosition,
  GAP_ASSUMPTIONS,
  GAP_MODEL,
  MIN_RESERVE_USD,
  MIN_TX_24H,
} from "@repo/nexus";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

export type NexusReadStore = Pick<
  NexusStore,
  | "listRuns"
  | "getRun"
  | "getSettings"
  | "updateSettings"
  | "activeRun"
  | "countRuns"
  | "lastCreatedAt"
  | "msSinceLastCreated"
  | "lastPollAt"
  | "countEvents"
  | "listWatchlist"
  | "getWatchlistItem"
  | "nextInRotation"
  | "enqueue"
  | "traceStats"
  | "observationsSince"
  | "lastRiskByMint"
  | "latestObservation"
  | "latestStress"
  | "latestGapScans"
  | "gapPointsSince"
  | "listAlerts"
>;

export interface NexusRouteDeps {
  store: NexusReadStore;
  /** Cached upstream lookups for the status card; null when unavailable. */
  solPrice: () => Promise<number | null>;
  slot: () => Promise<number | null>;
  config: {
    intervalMs: number;
    manualCooldownMs: number;
    cluster: AgentStatus["cluster"];
    coingeckoPlan: AgentStatus["coingeckoPlan"];
    model: string;
    llmProvider: string;
    fallbackModel: string | null;
    fallbackProvider: string | null;
    promptVersion: string;
    /** Bearer token for PUT /v1/settings; null leaves settings read-only over the API. */
    adminToken: string | null;
  };
  now: () => number;
}

const ListQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(200) });
const IdParams = z.object({ id: z.coerce.number().int().positive() });
const SERIES_POINTS = 48;
/** Market data older than this is flagged stale in a position check. */
const POSITION_FRESH_MS = 5 * 60_000;

export function registerNexusRoutes(app: FastifyInstance, deps: NexusRouteDeps): void {
  const { store } = deps;

  app.get("/v1/runs", async (request, reply) => {
    const query = ListQuery.safeParse(request.query);
    if (!query.success) return badRequest(reply, z.prettifyError(query.error));
    const rows = await store.listRuns(query.data.limit);
    return rows.map(toSummary);
  });

  app.get("/v1/runs/:id", async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return badRequest(reply, "id must be a positive integer");
    const row = await store.getRun(params.data.id);
    if (!row) return send(reply, 404, "not_found", `Run ${params.data.id} not found`);
    const detail: RunDetail = {
      ...toSummary(row),
      assessment: row.assessment,
      toolTrace: row.tool_trace,
      evidence: row.evidence.map(({ data: _data, ...rest }) => rest),
    };
    return detail;
  });

  // Public and unauthenticated for the demo, so manual runs are rate limited globally.
  app.post("/v1/runs", async (request, reply) => {
    const body = ManualRunRequest.safeParse(request.body ?? {});
    if (!body.success) return badRequest(reply, z.prettifyError(body.error));

    // Elapsed time comes from the DB clock, the same clock that stamped the last run.
    const elapsed = await store.msSinceLastCreated("manual");
    if (elapsed !== null) {
      const waitMs = deps.config.manualCooldownMs - elapsed;
      if (waitMs > 0) {
        reply.header("retry-after", Math.ceil(waitMs / 1000));
        return send(
          reply,
          429,
          "cooldown",
          `Manual runs are limited; try again in ${Math.ceil(waitMs / 1000)}s`,
        );
      }
    }

    const item = body.data.mint
      ? await store.getWatchlistItem(body.data.mint)
      : await store.nextInRotation();
    if (!item) return badRequest(reply, "mint is not on the watchlist");

    const id = await store.enqueue("manual", item);
    if (id === null)
      return send(reply, 409, "busy", "An investigation is already queued or running");
    return reply.status(202).send({ id, symbol: item.symbol, mint: item.mint });
  });

  app.get("/v1/status", async (_request, reply) => {
    const [
      active,
      totalRuns,
      lastScheduled,
      lastPollAt,
      eventsDetected,
      watchlist,
      stats,
      solPriceUsd,
      slot,
      stored,
    ] = await Promise.all([
      store.activeRun(),
      store.countRuns(),
      store.lastCreatedAt("scheduled"),
      store.lastPollAt(),
      store.countEvents(),
      store.listWatchlist(),
      store.traceStats(50),
      deps.solPrice(),
      deps.slot(),
      store.getSettings(),
    ]);
    if (!stored) return settingsMissing(reply);
    const service = (source: string): ServiceStats => {
      const s = stats.find((x) => x.source === source);
      return {
        calls: s?.calls ?? 0,
        failures: s?.failures ?? 0,
        avgLatencyMs: s?.avgLatencyMs ?? null,
        tools: s?.tools ?? [],
      };
    };
    const status: AgentStatus = {
      running: active !== null,
      activeRun: active ? { id: active.id, symbol: active.symbol, phase: active.phase } : null,
      totalRuns,
      intervalMs: deps.config.intervalMs,
      nextScheduledAt: lastScheduled
        ? new Date(Date.parse(lastScheduled) + deps.config.intervalMs).toISOString()
        : null,
      lastPollAt,
      watchlistSize: watchlist.length,
      eventsDetected,
      cluster: deps.config.cluster,
      slot,
      solPriceUsd,
      coingeckoPlan: deps.config.coingeckoPlan,
      model: deps.config.model,
      llmProvider: deps.config.llmProvider,
      fallbackModel: deps.config.fallbackModel,
      fallbackProvider: deps.config.fallbackProvider,
      promptVersion: deps.config.promptVersion,
      services: { coingecko: service("coingecko"), helius: service("helius"), llm: service("llm") },
      manualCooldownMs: deps.config.manualCooldownMs,
      detector: stored.settings.detector,
      riskBands: riskBandsOf(stored.settings.bands),
      settingsVersion: stored.version,
      tools: AGENT_TOOLS,
    };
    return status;
  });

  app.get("/v1/settings", async (_request, reply) => {
    const stored = await store.getSettings();
    if (!stored) return settingsMissing(reply);
    return toSettingsRecord(stored);
  });

  // Changes the live scoring model, so it needs the admin token; the dashboard itself has no auth.
  app.put("/v1/settings", async (request, reply) => {
    const token = deps.config.adminToken;
    if (!token) return send(reply, 403, "read_only", "Settings are read-only on this server");
    if (!bearerMatches(request.headers.authorization, token)) {
      return send(reply, 401, "unauthorized", "A valid admin token is required");
    }
    const body = SettingsUpdate.safeParse(request.body);
    if (!body.success) return badRequest(reply, z.prettifyError(body.error));
    const updated = await store.updateSettings(body.data.settings, body.data.version);
    if (!updated) {
      return send(
        reply,
        409,
        "version_conflict",
        "Settings changed since you read them; fetch them again and retry",
      );
    }
    request.log.info({ version: updated.version }, "nexus settings updated");
    return toSettingsRecord(updated);
  });

  // Read-only and computed from the latest polled data: no upstream call per request.
  app.get("/v1/position", async (request, reply) => {
    const query = PositionQuery.safeParse(request.query);
    if (!query.success) return badRequest(reply, z.prettifyError(query.error));
    const { mint, amountUsd } = query.data;

    const item = await store.getWatchlistItem(mint);
    if (!item) return badRequest(reply, "mint is not on the watchlist");
    const [obs, stress] = await Promise.all([
      store.latestObservation(mint),
      store.latestStress(mint),
    ]);
    if (!obs || obs.price_usd === null || obs.liquidity_usd === null || obs.liquidity_usd <= 0) {
      return send(reply, 503, "no_market_data", `No recent price and liquidity for ${item.symbol}`);
    }

    const result: PositionCheck = {
      token: item,
      market: {
        priceUsd: obs.price_usd,
        liquidityUsd: obs.liquidity_usd,
        fetchedAt: obs.fetched_at,
        stale: deps.now() - Date.parse(obs.fetched_at) > POSITION_FRESH_MS,
        provenance: {
          source: obs.source === "coingecko" ? "coingecko" : "fixture",
          endpoint: obs.endpoint,
          fetchedAt: obs.fetched_at,
          observedAt: null,
          isFixture: obs.source !== "coingecko",
        },
      },
      ...checkPosition({
        priceUsd: obs.price_usd,
        liquidityUsd: obs.liquidity_usd,
        amountUsd,
        stress,
      }),
    };
    return result;
  });

  app.get("/v1/alerts", async (request, reply) => {
    const query = AlertsQuery.safeParse(request.query);
    if (!query.success) return badRequest(reply, z.prettifyError(query.error));
    const rows = await store.listAlerts(query.data.limit, query.data.kind);
    return rows.map(
      (r): Alert => ({
        id: r.id,
        kind: r.kind,
        severity: r.severity,
        mint: r.mint,
        symbol: r.symbol,
        title: r.title,
        body: r.body,
        data: r.data,
        createdAt: r.created_at,
      }),
    );
  });

  app.get("/v1/gaps", async () => {
    const [watchlist, latest, points] = await Promise.all([
      store.listWatchlist(),
      store.latestGapScans(),
      store.gapPointsSince(new Date(deps.now() - 24 * 3_600_000)),
    ]);
    const newest = latest.reduce<(typeof latest)[number] | null>(
      (a, b) => (!a || b.scanned_at > a.scanned_at ? b : a),
      null,
    );
    const rows = watchlist.map((item) => {
      const scan = latest.find((l) => l.mint === item.mint);
      const mine = points.filter((p) => p.mint === item.mint);
      return {
        mint: item.mint,
        symbol: item.symbol,
        name: item.name,
        scannedAt: scan?.scanned_at ?? null,
        poolsScanned: scan?.pools_scanned ?? 0,
        pools: scan?.pools ?? [],
        best: scan?.best ?? null,
        series: downsample(
          mine.map((p) => p.gross_gap_pct ?? 0),
          SERIES_POINTS,
        ),
        profitableScans24h: mine.filter((p) => (p.profit_usd ?? 0) > 0.01).length,
        scans24h: mine.length,
      };
    });
    // Biggest modeled profit first, then the widest gap.
    rows.sort(
      (a, b) =>
        (b.best?.profitUsd ?? 0) - (a.best?.profitUsd ?? 0) ||
        (b.best?.grossGapPct ?? 0) - (a.best?.grossGapPct ?? 0),
    );
    const report: GapReport = {
      rows,
      model: GAP_MODEL,
      minReserveUsd: MIN_RESERVE_USD,
      minTx24h: MIN_TX_24H,
      assumptions: GAP_ASSUMPTIONS,
      provenance: newest
        ? {
            source: "coingecko",
            endpoint: newest.endpoint,
            fetchedAt: newest.scanned_at,
            observedAt: null,
            isFixture: false,
          }
        : null,
    };
    return report;
  });

  app.get("/v1/markets", async () => {
    const [watchlist, observations, risk] = await Promise.all([
      store.listWatchlist(),
      store.observationsSince(new Date(deps.now() - 24 * 3_600_000)),
      store.lastRiskByMint(),
    ]);
    return watchlist.map((item): MarketRow => {
      const points = observations.filter((o) => o.mint === item.mint);
      const latest = points.at(-1);
      const prices = points.map((p) => p.price_usd).filter((p): p is number => p !== null);
      const first = prices[0];
      const last = prices.at(-1);
      return {
        mint: item.mint,
        symbol: item.symbol,
        name: item.name,
        priceUsd: latest?.price_usd ?? null,
        liquidityUsd: latest?.liquidity_usd ?? null,
        volume24hUsd: latest?.volume_24h_usd ?? null,
        marketCapUsd: latest?.market_cap_usd ?? latest?.fdv_usd ?? null,
        changePct: first && last && prices.length > 1 ? ((last - first) / first) * 100 : null,
        series: downsample(prices, SERIES_POINTS),
        fetchedAt: latest?.fetched_at ?? null,
        lastRiskScore: risk.get(item.mint) ?? null,
      };
    });
  });
}

export function toSummary(row: InvestigationRow): RunSummary {
  return {
    id: row.id,
    status: row.status,
    trigger: row.trigger,
    mint: row.mint,
    symbol: row.symbol,
    phase: row.phase,
    riskScore: row.risk_score,
    insight: row.insight,
    metrics: row.metrics,
    sourceCalls: countCalls(row.tool_trace),
    assessmentHash: row.assessment_hash,
    model: row.model,
    error: row.error,
    failedPhase: row.failed_phase,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms,
  };
}

function countCalls(trace: ToolTraceEntry[]): SourceCalls {
  const calls: SourceCalls = { coingecko: 0, helius: 0, llm: 0 };
  for (const entry of trace) {
    if (entry.source === "coingecko" || entry.source === "helius" || entry.source === "llm") {
      calls[entry.source]++;
    }
  }
  return calls;
}

function downsample(values: number[], max: number): number[] {
  if (values.length <= max) return values;
  const step = values.length / max;
  return Array.from({ length: max }, (_, i) => values[Math.floor(i * step)] as number);
}

function toSettingsRecord(stored: {
  version: number;
  updatedAt: string;
  settings: SettingsRecord["settings"];
}): SettingsRecord {
  return { ...stored, riskBands: riskBandsOf(stored.settings.bands) };
}

function settingsMissing(reply: FastifyReply) {
  return send(reply, 503, "settings_missing", "nexus_settings is empty; apply the migrations");
}

/** Constant-time compare of digests, so neither content nor length leaks through timing. */
function bearerMatches(header: string | undefined, token: string): boolean {
  const presented = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(token));
}

function badRequest(reply: FastifyReply, message: string) {
  return send(reply, 400, "bad_request", message);
}

function send(reply: FastifyReply, status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return reply.status(status).send(body);
}
