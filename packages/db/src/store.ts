import {
  AgentPhase,
  AlertKind,
  AlertSeverity,
  Assessment,
  Evidence,
  GapOpportunity,
  GapPool,
  InvestigationStatus,
  InvestigationTrigger,
  NexusSettings,
  RunMetrics,
  ToolTraceEntry,
} from "@repo/contracts";
import { z } from "zod";
import type { Sql } from "./client.ts";

// postgres.js returns int8 and numeric as strings; convert at this boundary only for values that
// are display figures (USD prices, liquidity), never raw on-chain token amounts.
const numeric = z
  .union([z.string(), z.number()])
  .nullable()
  .transform((v) => {
    if (v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  });
const id = z.union([z.string(), z.number(), z.bigint()]).transform((v) => Number(v));
const timestamp = z.date().transform((d) => d.toISOString());
const nullableTimestamp = z
  .date()
  .nullable()
  .transform((d) => d?.toISOString() ?? null);

export const WatchlistItem = z.object({
  mint: z.string(),
  symbol: z.string(),
  name: z.string(),
});
export type WatchlistItem = z.infer<typeof WatchlistItem>;

export const ObservationRow = z.object({
  mint: z.string(),
  price_usd: numeric,
  liquidity_usd: numeric,
  volume_24h_usd: numeric,
  market_cap_usd: numeric,
  fdv_usd: numeric,
  fetched_at: timestamp,
});
export type ObservationRow = z.infer<typeof ObservationRow>;

export const LatestObservationRow = ObservationRow.extend({
  source: z.string(),
  endpoint: z.string(),
});
export type LatestObservationRow = z.infer<typeof LatestObservationRow>;

export const StressRow = z.object({ id, stress: numeric });
export type StressRow = z.infer<typeof StressRow>;

export const GapScanRow = z.object({
  mint: z.string(),
  scanned_at: timestamp,
  pools_scanned: z.number(),
  pools: z.array(GapPool),
  best: GapOpportunity.nullable(),
  endpoint: z.string(),
});
export type GapScanRow = z.infer<typeof GapScanRow>;

export const GapPointRow = z.object({
  mint: z.string(),
  scanned_at: timestamp,
  gross_gap_pct: numeric,
  profit_usd: numeric,
});
export type GapPointRow = z.infer<typeof GapPointRow>;

export const AlertRow = z.object({
  id,
  kind: AlertKind,
  severity: AlertSeverity,
  mint: z.string().nullable(),
  symbol: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  data: z.record(z.string(), z.unknown()),
  created_at: timestamp,
});
export type AlertRow = z.infer<typeof AlertRow>;

export interface AlertInput {
  kind: AlertKind;
  severity: AlertSeverity;
  mint: string | null;
  symbol: string | null;
  title: string;
  body: string;
  data: Record<string, unknown>;
  dedupKey: string;
}

export interface GapScanInput {
  mint: string;
  scannedAt: string;
  poolsScanned: number;
  pools: GapPool[];
  best: GapOpportunity | null;
  endpoint: string;
}

export interface ObservationInput {
  mint: string;
  priceUsd: string | null;
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  marketCapUsd: string | null;
  fdvUsd: string | null;
  source: string;
  endpoint: string;
  fetchedAt: string;
  isFixture: boolean;
}

export const InvestigationRow = z.object({
  id,
  status: InvestigationStatus,
  trigger: InvestigationTrigger,
  mint: z.string(),
  symbol: z.string(),
  phase: AgentPhase.nullable(),
  risk_score: z.number().int().nullable(),
  insight: z.string().nullable(),
  metrics: RunMetrics.nullable(),
  tool_trace: z.array(ToolTraceEntry),
  assessment_hash: z.string().nullable(),
  model: z.string().nullable(),
  error: z.string().nullable(),
  failed_phase: z.string().nullable(),
  created_at: timestamp,
  started_at: nullableTimestamp,
  finished_at: nullableTimestamp,
  duration_ms: z.number().int().nullable(),
});
export type InvestigationRow = z.infer<typeof InvestigationRow>;

export const InvestigationDetailRow = InvestigationRow.extend({
  assessment: Assessment.nullable(),
  evidence: z.array(Evidence),
});
export type InvestigationDetailRow = z.infer<typeof InvestigationDetailRow>;

export interface InvestigationResult {
  status: "published" | "abstained" | "failed";
  riskScore: number | null;
  insight: string | null;
  assessment: Assessment | null;
  metrics: RunMetrics | null;
  toolTrace: ToolTraceEntry[];
  evidence: Evidence[];
  model: string | null;
  promptVersion: string;
  assessmentHash: string | null;
  error: string | null;
  failedPhase: string | null;
}

export interface StoredSettings {
  version: number;
  updatedAt: string;
  settings: NexusSettings;
}

const SettingsRow = z.object({
  version: z.number().int(),
  settings: NexusSettings,
  updated_at: timestamp,
});

function parseSettingsRow(row: unknown): StoredSettings {
  const r = SettingsRow.parse(row);
  return { version: r.version, updatedAt: r.updated_at, settings: r.settings };
}

export interface TraceStats {
  source: string;
  calls: number;
  failures: number;
  avgLatencyMs: number | null;
  tools: string[];
}

const SUMMARY_COLUMNS = [
  "id",
  "status",
  "trigger",
  "mint",
  "symbol",
  "phase",
  "risk_score",
  "insight",
  "metrics",
  "tool_trace",
  "assessment_hash",
  "model",
  "error",
  "failed_phase",
  "created_at",
  "started_at",
  "finished_at",
  "duration_ms",
];

/** All Nexus persistence. Every row leaving Postgres is validated with zod. */
export class NexusStore {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** The live risk and detector settings; null only if the seed row is missing. */
  async getSettings(): Promise<StoredSettings | null> {
    const [row] = await this.#sql`
      select version, settings, updated_at from nexus_settings where id = 1`;
    return row ? parseSettingsRow(row) : null;
  }

  /**
   * Replaces the settings when `expectedVersion` is still current. Returns null on a version
   * conflict, so two editors can't silently overwrite each other.
   */
  async updateSettings(
    settings: NexusSettings,
    expectedVersion: number,
  ): Promise<StoredSettings | null> {
    const [row] = await this.#sql`
      update nexus_settings
      set settings = ${this.#sql.json(toJson(settings))}, version = version + 1, updated_at = now()
      where id = 1 and version = ${expectedVersion}
      returning version, settings, updated_at`;
    return row ? parseSettingsRow(row) : null;
  }

  async listWatchlist(): Promise<WatchlistItem[]> {
    const rows = await this.#sql`
      select mint, symbol, name from watchlist where enabled order by created_at, symbol`;
    return z.array(WatchlistItem).parse(rows);
  }

  async getWatchlistItem(mint: string): Promise<WatchlistItem | null> {
    const rows = await this.#sql`
      select mint, symbol, name from watchlist where mint = ${mint} and enabled`;
    return rows[0] ? WatchlistItem.parse(rows[0]) : null;
  }

  async insertObservations(rows: ObservationInput[]): Promise<void> {
    if (rows.length === 0) return;
    await this.#sql`insert into market_observations ${this.#sql(
      rows.map((r) => ({
        mint: r.mint,
        price_usd: r.priceUsd,
        liquidity_usd: r.liquidityUsd,
        volume_24h_usd: r.volume24hUsd,
        market_cap_usd: r.marketCapUsd,
        fdv_usd: r.fdvUsd,
        source: r.source,
        endpoint: r.endpoint,
        fetched_at: r.fetchedAt,
        is_fixture: r.isFixture,
      })),
    )}`;
  }

  /** Most recent observation per mint fetched at or before `at`. */
  async observationsAt(at: Date): Promise<ObservationRow[]> {
    const rows = await this.#sql`
      select distinct on (mint) mint, price_usd, liquidity_usd, volume_24h_usd, market_cap_usd,
        fdv_usd, fetched_at
      from market_observations
      where fetched_at <= ${at} and not is_fixture
      order by mint, fetched_at desc`;
    return z.array(ObservationRow).parse(rows);
  }

  async observationsSince(since: Date): Promise<ObservationRow[]> {
    const rows = await this.#sql`
      select mint, price_usd, liquidity_usd, volume_24h_usd, market_cap_usd, fdv_usd, fetched_at
      from market_observations
      where fetched_at >= ${since} and not is_fixture
      order by fetched_at`;
    return z.array(ObservationRow).parse(rows);
  }

  async lastPollAt(): Promise<string | null> {
    const [row] = await this.#sql`select max(fetched_at) as at from market_observations`;
    return z.object({ at: nullableTimestamp }).parse(row).at;
  }

  async insertGapScans(scans: GapScanInput[]): Promise<void> {
    for (const scan of scans) {
      await this.#sql`
        insert into gap_scans
          (mint, scanned_at, pools_scanned, pools, best, gross_gap_pct, profit_usd, endpoint)
        values (
          ${scan.mint}, ${scan.scannedAt}, ${scan.poolsScanned},
          ${this.#sql.json(toJson(scan.pools))},
          ${scan.best ? this.#sql.json(toJson(scan.best)) : null},
          ${scan.best?.grossGapPct ?? null}, ${scan.best?.profitUsd ?? null}, ${scan.endpoint}
        )`;
    }
  }

  async latestGapScans(): Promise<GapScanRow[]> {
    const rows = await this.#sql`
      select distinct on (mint) mint, scanned_at, pools_scanned, pools, best, endpoint
      from gap_scans order by mint, scanned_at desc`;
    return z.array(GapScanRow).parse(rows);
  }

  async gapPointsSince(since: Date): Promise<GapPointRow[]> {
    const rows = await this.#sql`
      select mint, scanned_at, gross_gap_pct, profit_usd from gap_scans
      where scanned_at >= ${since} order by scanned_at`;
    return z.array(GapPointRow).parse(rows);
  }

  /** Records an alert; returns its id, or null when the dedup key already fired. */
  async insertAlert(alert: AlertInput): Promise<number | null> {
    const rows = await this.#sql`
      insert into alerts (kind, severity, mint, symbol, title, body, data, dedup_key)
      values (
        ${alert.kind}, ${alert.severity}, ${alert.mint}, ${alert.symbol}, ${alert.title},
        ${alert.body}, ${this.#sql.json(toJson(alert.data))}, ${alert.dedupKey}
      )
      on conflict (dedup_key) do nothing
      returning id`;
    return rows[0] ? z.object({ id }).parse(rows[0]).id : null;
  }

  async listAlerts(limit: number, kind?: AlertKind): Promise<AlertRow[]> {
    const rows = kind
      ? await this.#sql`
          select id, kind, severity, mint, symbol, title, body, data, created_at from alerts
          where kind = ${kind} order by id desc limit ${limit}`
      : await this.#sql`
          select id, kind, severity, mint, symbol, title, body, data, created_at from alerts
          order by id desc limit ${limit}`;
    return z.array(AlertRow).parse(rows);
  }

  /** Alerts not yet sent outbound, newest window only, so enabling delivery never floods. */
  async pendingDeliveries(since: Date, maxAttempts: number, limit: number): Promise<AlertRow[]> {
    const rows = await this.#sql`
      select id, kind, severity, mint, symbol, title, body, data, created_at from alerts
      where delivered_at is null and delivery_attempts < ${maxAttempts} and created_at >= ${since}
      order by id limit ${limit}`;
    return z.array(AlertRow).parse(rows);
  }

  async markDelivered(alertId: number): Promise<void> {
    await this.#sql`
      update alerts set delivered_at = now(), delivery_attempts = delivery_attempts + 1,
        delivery_error = null
      where id = ${alertId}`;
  }

  async markDeliveryFailed(alertId: number, error: string): Promise<void> {
    await this.#sql`
      update alerts set delivery_attempts = delivery_attempts + 1,
        delivery_error = ${error.slice(0, 500)}
      where id = ${alertId}`;
  }

  async hasAlert(dedupKey: string): Promise<boolean> {
    const rows = await this.#sql`select 1 from alerts where dedup_key = ${dedupKey} limit 1`;
    return rows.length > 0;
  }

  /** Newest scored run for a token before the given run, for risk-change alerts. */
  async previousRisk(
    mint: string,
    beforeId: number,
  ): Promise<{ runId: number; score: number } | null> {
    const rows = await this.#sql`
      select id, risk_score from investigations
      where mint = ${mint} and id < ${beforeId} and risk_score is not null
      order by id desc limit 1`;
    const row = rows[0] ? z.object({ id, risk_score: z.number() }).parse(rows[0]) : null;
    return row ? { runId: row.id, score: row.risk_score } : null;
  }

  async pruneAlerts(olderThan: Date): Promise<void> {
    await this.#sql`delete from alerts where created_at < ${olderThan}`;
  }

  async pruneGapScans(olderThan: Date): Promise<void> {
    await this.#sql`delete from gap_scans where scanned_at < ${olderThan}`;
  }

  async pruneObservations(olderThan: Date): Promise<void> {
    await this.#sql`delete from market_observations where fetched_at < ${olderThan}`;
  }

  /** Records a detected event; returns its id, or null when this window already has one. */
  async insertEvent(event: {
    mint: string;
    kind: "price_drop" | "liquidity_drop";
    changePct: number;
    windowMinutes: number;
    bucket: Date;
  }): Promise<number | null> {
    const rows = await this.#sql`
      insert into market_events (mint, kind, change_pct, window_minutes, bucket)
      values (${event.mint}, ${event.kind}, ${event.changePct}, ${event.windowMinutes}, ${event.bucket})
      on conflict do nothing
      returning id`;
    return rows[0] ? z.object({ id }).parse(rows[0]).id : null;
  }

  async linkEvent(eventId: number, investigationId: number): Promise<void> {
    await this
      .#sql`update market_events set investigation_id = ${investigationId} where id = ${eventId}`;
  }

  async countEvents(): Promise<number> {
    const [row] = await this.#sql`select count(*)::int as n from market_events`;
    return z.object({ n: z.number() }).parse(row).n;
  }

  /** Queues an investigation. Returns null if one is already queued or running. */
  async enqueue(trigger: InvestigationTrigger, item: WatchlistItem): Promise<number | null> {
    const rows = await this.#sql`
      insert into investigations (trigger, mint, symbol)
      values (${trigger}, ${item.mint}, ${item.symbol})
      on conflict do nothing
      returning id`;
    return rows[0] ? z.object({ id }).parse(rows[0]).id : null;
  }

  async claimNext(): Promise<InvestigationRow | null> {
    const rows = await this.#sql`
      update investigations set status = 'running', started_at = now()
      where id = (
        select id from investigations where status = 'queued'
        order by id limit 1 for update skip locked
      )
      returning ${this.#sql(SUMMARY_COLUMNS)}`;
    return rows[0] ? InvestigationRow.parse(rows[0]) : null;
  }

  async setPhase(investigationId: number, phase: AgentPhase): Promise<void> {
    await this.#sql`update investigations set phase = ${phase} where id = ${investigationId}`;
  }

  async finish(investigationId: number, result: InvestigationResult): Promise<void> {
    await this.#sql`
      update investigations set
        status = ${result.status},
        phase = null,
        risk_score = ${result.riskScore},
        insight = ${result.insight},
        assessment = ${result.assessment ? this.#sql.json(toJson(result.assessment)) : null},
        metrics = ${result.metrics ? this.#sql.json(toJson(result.metrics)) : null},
        tool_trace = ${this.#sql.json(toJson(result.toolTrace))},
        evidence = ${this.#sql.json(toJson(result.evidence))},
        model = ${result.model},
        prompt_version = ${result.promptVersion},
        assessment_hash = ${result.assessmentHash},
        error = ${result.error},
        failed_phase = ${result.failedPhase},
        finished_at = now(),
        duration_ms = (extract(epoch from now() - coalesce(started_at, created_at)) * 1000)::int
      where id = ${investigationId}`;
  }

  /** Fails runs orphaned by a crashed worker so the single-active slot frees up. */
  async failStale(olderThanMs: number): Promise<number> {
    const rows = await this.#sql`
      update investigations set
        status = 'failed', phase = null, error = 'worker stopped before the run finished',
        failed_phase = coalesce(phase, 'queued'), finished_at = now()
      where status in ('queued', 'running')
        and coalesce(started_at, created_at) < now() - make_interval(secs => ${olderThanMs / 1000})
      returning id`;
    return rows.length;
  }

  async listRuns(limit: number): Promise<InvestigationRow[]> {
    const rows = await this.#sql`
      select ${this.#sql(SUMMARY_COLUMNS)} from investigations
      order by id desc limit ${limit}`;
    return z.array(InvestigationRow).parse(rows);
  }

  async getRun(investigationId: number): Promise<InvestigationDetailRow | null> {
    const rows = await this.#sql`
      select ${this.#sql(SUMMARY_COLUMNS)}, assessment, evidence from investigations
      where id = ${investigationId}`;
    return rows[0] ? InvestigationDetailRow.parse(rows[0]) : null;
  }

  async activeRun(): Promise<InvestigationRow | null> {
    const rows = await this.#sql`
      select ${this.#sql(SUMMARY_COLUMNS)} from investigations
      where status in ('queued', 'running') limit 1`;
    return rows[0] ? InvestigationRow.parse(rows[0]) : null;
  }

  async countRuns(): Promise<number> {
    const [row] = await this.#sql`select count(*)::int as n from investigations`;
    return z.object({ n: z.number() }).parse(row).n;
  }

  /**
   * Milliseconds since the newest run of this trigger, measured by the database clock (both ends
   * are DB time, so a skewed app or container clock can't make a run look due early).
   * Null when there has never been one.
   */
  async msSinceLastCreated(trigger: InvestigationTrigger): Promise<number | null> {
    const [row] = await this.#sql`
      select extract(epoch from (now() - max(created_at))) * 1000 as ms
      from investigations where trigger = ${trigger}`;
    return z.object({ ms: numeric }).parse(row).ms;
  }

  async lastCreatedAt(trigger: InvestigationTrigger): Promise<string | null> {
    const [row] = await this.#sql`
      select max(created_at) as at from investigations where trigger = ${trigger}`;
    return z.object({ at: nullableTimestamp }).parse(row).at;
  }

  /** Watchlist item investigated least recently (never-investigated first). */
  async nextInRotation(): Promise<WatchlistItem | null> {
    const rows = await this.#sql`
      select w.mint, w.symbol, w.name
      from watchlist w
      left join lateral (
        select max(created_at) as last from investigations i where i.mint = w.mint
      ) l on true
      where w.enabled
      order by l.last nulls first, w.created_at, w.symbol
      limit 1`;
    return rows[0] ? WatchlistItem.parse(rows[0]) : null;
  }

  async latestObservation(mint: string): Promise<LatestObservationRow | null> {
    const rows = await this.#sql`
      select mint, price_usd, liquidity_usd, volume_24h_usd, market_cap_usd, fdv_usd, fetched_at,
        source, endpoint
      from market_observations
      where mint = ${mint} and not is_fixture
      order by fetched_at desc limit 1`;
    return rows[0] ? LatestObservationRow.parse(rows[0]) : null;
  }

  /** Modeled 30% top-10 sell impact from the newest investigation that produced one. */
  async latestStress(mint: string): Promise<{ runId: number; impactPct: number } | null> {
    const rows = await this.#sql`
      select id, metrics->>'stressImpactPct' as stress from investigations
      where mint = ${mint} and status in ('published', 'abstained') and metrics->>'stressImpactPct' is not null
      order by id desc limit 1`;
    const row = rows[0] ? StressRow.parse(rows[0]) : null;
    return row && row.stress !== null ? { runId: row.id, impactPct: row.stress } : null;
  }

  async lastRiskByMint(): Promise<Map<string, number>> {
    const rows = await this.#sql`
      select distinct on (mint) mint, risk_score from investigations
      where risk_score is not null order by mint, id desc`;
    const parsed = z.array(z.object({ mint: z.string(), risk_score: z.number() })).parse(rows);
    return new Map(parsed.map((r) => [r.mint, r.risk_score]));
  }

  /** Provider call counts and latency across the most recent runs' tool traces. */
  async traceStats(recentRuns: number): Promise<TraceStats[]> {
    const rows = await this.#sql`
      with recent as (
        select tool_trace from investigations where finished_at is not null
        order by id desc limit ${recentRuns}
      )
      select e->>'source' as source,
        count(*)::int as calls,
        count(*) filter (where not (e->>'ok')::boolean)::int as failures,
        round(avg((e->>'durationMs')::numeric))::int as avg_latency_ms,
        array_agg(distinct e->>'tool' order by e->>'tool') as tools
      from recent, jsonb_array_elements(tool_trace) e
      group by 1`;
    return z
      .array(
        z.object({
          source: z.string(),
          calls: z.number(),
          failures: z.number(),
          avg_latency_ms: z.number().nullable(),
          tools: z.array(z.string()),
        }),
      )
      .parse(rows)
      .map((r) => ({
        source: r.source,
        calls: r.calls,
        failures: r.failures,
        avgLatencyMs: r.avg_latency_ms,
        tools: r.tools,
      }));
  }
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** Round-trips through JSON so values (Dates, undefined) match exactly what is stored. */
function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}
