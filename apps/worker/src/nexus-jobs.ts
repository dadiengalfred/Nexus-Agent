import type { NexusStore } from "@repo/db";
import type { LlmClient } from "@repo/llm";
import {
  BRIEF_PROMPT_VERSION,
  buildBriefFacts,
  type ChainSource,
  describeGapAlert,
  describeRiskChange,
  describeShock,
  detectShocks,
  findGap,
  formatAlertHtml,
  type GapThreshold,
  investigate,
  type MarketSource,
  passesGapThreshold,
  pollMarkets,
  renderBrief,
  toGapPools,
  writeBriefIntro,
} from "@repo/nexus";
import type { CoinGeckoClient, TelegramClient } from "@repo/providers";
import type { Logger } from "@repo/runtime";
import type { ScheduledJob } from "./scheduler.ts";

export interface NexusJobDeps {
  store: NexusStore;
  coingecko: MarketSource & Pick<CoinGeckoClient, "onchainTokensMulti">;
  helius: ChainSource;
  llm: Pick<LlmClient, "chat" | "model">;
  logger: Logger;
  intervalMinutes: number;
  pollSeconds: number;
  gapScanSeconds: number;
  gapThreshold: GapThreshold;
  /** UTC hour the morning brief is due; a missed brief is caught up on the next tick. */
  briefHourUtc: number;
  /** Outbound delivery; null keeps alerts in the dashboard only. */
  telegram: Pick<TelegramClient, "sendHtml"> | null;
  dashboardUrl: string | null;
  now?: () => Date;
}

const OBSERVATION_RETENTION_MS = 7 * 24 * 3_600_000;
const GAP_RETENTION_MS = 24 * 3_600_000;
const ALERT_RETENTION_MS = 7 * 24 * 3_600_000;
/** A gap that flaps around the threshold alerts at most once per token per hour. */
const GAP_ALERT_COOLDOWN_MS = 3_600_000;
/** Only alerts this recent are sent outbound, so turning delivery on never floods the chat. */
const DELIVERY_WINDOW_MS = 3_600_000;
const DELIVERY_MAX_ATTEMPTS = 5;
const DAY_MS = 24 * 3_600_000;
/** Well past the investigation budget: a run this old was orphaned by a crash or restart. */
const STALE_RUN_MS = 10 * 60_000;

export function nexusJobs(deps: NexusJobDeps): ScheduledJob[] {
  const now = deps.now ?? (() => new Date());
  const { store, logger } = deps;

  // Read on every job so a change made through the API applies from the next poll or run.
  const loadSettings = async () => {
    const stored = await store.getSettings();
    if (!stored) throw new Error("nexus_settings row is missing; apply the database migrations");
    return stored;
  };

  const pollAndDetect: ScheduledJob = {
    name: "nexus.poll-markets",
    intervalMs: deps.pollSeconds * 1000,
    async run() {
      const watchlist = await store.listWatchlist();
      if (watchlist.length === 0) return;
      const observations = await pollMarkets(
        deps.coingecko,
        watchlist.map((w) => w.mint),
      );
      await store.insertObservations(observations);

      const { settings } = await loadSettings();
      const at = now();
      const baseline = await store.observationsAt(
        new Date(at.getTime() - settings.detector.windowMinutes * 60_000),
      );
      const toPoint = (o: {
        mint: string;
        priceUsd: string | null;
        liquidityUsd: string | null;
        fetchedAt: string;
      }) => ({
        mint: o.mint,
        priceUsd: o.priceUsd === null ? null : Number(o.priceUsd),
        liquidityUsd: o.liquidityUsd === null ? null : Number(o.liquidityUsd),
        fetchedAt: o.fetchedAt,
      });
      const events = detectShocks(
        observations.map(toPoint),
        baseline.map((b) => ({
          mint: b.mint,
          priceUsd: b.price_usd,
          liquidityUsd: b.liquidity_usd,
          fetchedAt: b.fetched_at,
        })),
        at,
        settings.detector,
      );

      for (const event of events) {
        const eventId = await store.insertEvent(event);
        if (eventId === null) continue;
        const item = watchlist.find((w) => w.mint === event.mint);
        if (!item) continue;
        const runId = await store.enqueue("shock", item);
        if (runId !== null) await store.linkEvent(eventId, runId);
        await store.insertAlert({
          kind: "shock",
          ...describeShock(item.symbol, event, runId),
          mint: item.mint,
          symbol: item.symbol,
          data: { eventId, runId, ...event, bucket: event.bucket.toISOString() },
          dedupKey: `shock:${eventId}`,
        });
        logger.warn({ event, runId }, "market shock detected");
      }
      logger.debug({ observed: observations.length, events: events.length }, "markets polled");
    },
  };

  const schedule: ScheduledJob = {
    name: "nexus.schedule",
    intervalMs: 15_000,
    async run() {
      const stale = await store.failStale(STALE_RUN_MS);
      if (stale > 0) logger.warn({ stale }, "marked orphaned investigations as failed");
      // Timed from the last scheduled run and measured by the DB clock, so neither restarts nor
      // clock skew between this process and the database can start runs early.
      const elapsed = await store.msSinceLastCreated("scheduled");
      const due = elapsed === null || elapsed >= deps.intervalMinutes * 60_000;
      if (!due) return;
      const item = await store.nextInRotation();
      if (!item) return;
      const runId = await store.enqueue("scheduled", item);
      if (runId !== null)
        logger.info({ runId, symbol: item.symbol }, "scheduled investigation queued");
    },
  };

  const runner: ScheduledJob = {
    name: "nexus.run-investigations",
    intervalMs: 2_000,
    async run() {
      const claimed = await store.claimNext();
      if (!claimed) return;
      const log = logger.child({
        runId: claimed.id,
        symbol: claimed.symbol,
        trigger: claimed.trigger,
      });
      log.info("investigation started");
      const [watchlist, stored] = await Promise.all([store.listWatchlist(), loadSettings()]);
      const outcome = await investigate(
        {
          coingecko: deps.coingecko,
          helius: deps.helius,
          llm: deps.llm,
          history: async (mint, since) =>
            (await store.observationsSince(since))
              .filter((o) => o.mint === mint)
              .map((o) => ({
                priceUsd: o.price_usd,
                liquidityUsd: o.liquidity_usd,
                fetchedAt: o.fetched_at,
              })),
          onPhase: (phase) => store.setPhase(claimed.id, phase),
          settings: stored,
        },
        {
          mint: claimed.mint,
          symbol: claimed.symbol,
          trigger: claimed.trigger,
          allowedMints: watchlist.map((w) => w.mint),
        },
      );
      await store.finish(claimed.id, outcome);
      if (outcome.riskScore !== null) {
        const previous = await store.previousRisk(claimed.mint, claimed.id);
        const text = describeRiskChange(
          claimed.symbol,
          previous,
          {
            runId: claimed.id,
            score: outcome.riskScore,
            insight: outcome.insight,
          },
          stored.settings,
        );
        if (text) {
          await store.insertAlert({
            kind: "risk",
            ...text,
            mint: claimed.mint,
            symbol: claimed.symbol,
            data: { runId: claimed.id, previous, score: outcome.riskScore },
            dedupKey: `risk:${claimed.id}`,
          });
        }
      }
      log.info(
        { status: outcome.status, riskScore: outcome.riskScore, error: outcome.error },
        "investigation finished",
      );
    },
  };

  // Gap Scanner: independent of investigations; one pools call per watchlist token.
  const scanGaps: ScheduledJob = {
    name: "nexus.scan-gaps",
    intervalMs: deps.gapScanSeconds * 1000,
    async run() {
      const [watchlist, previous] = await Promise.all([
        store.listWatchlist(),
        store.latestGapScans(),
      ]);
      const scans = [];
      for (const item of watchlist) {
        try {
          const { data, provenance } = await deps.coingecko.onchainTokenPools("solana", item.mint);
          const pools = toGapPools(item.mint, data);
          scans.push({
            mint: item.mint,
            scannedAt: provenance.fetchedAt,
            poolsScanned: data.length,
            pools,
            best: findGap(pools),
            endpoint: provenance.endpoint,
          });
        } catch (error) {
          logger.warn({ symbol: item.symbol, err: error }, "gap scan failed for token");
        }
      }
      await store.insertGapScans(scans);

      // Alert only on the crossing: above threshold now, not at the previous scan.
      for (const scan of scans) {
        if (!scan.best || !passesGapThreshold(scan.best, deps.gapThreshold)) continue;
        const before = previous.find((p) => p.mint === scan.mint)?.best ?? null;
        if (passesGapThreshold(before, deps.gapThreshold)) continue;
        const item = watchlist.find((w) => w.mint === scan.mint);
        if (!item) continue;
        const text = describeGapAlert(item.symbol, scan.best, deps.gapThreshold);
        const bucket = Math.floor(Date.parse(scan.scannedAt) / GAP_ALERT_COOLDOWN_MS);
        const alertId = await store.insertAlert({
          kind: "gap",
          ...text,
          mint: item.mint,
          symbol: item.symbol,
          data: { ...scan.best, scannedAt: scan.scannedAt, threshold: deps.gapThreshold },
          dedupKey: `gap:${item.mint}:${bucket}`,
        });
        if (alertId !== null) logger.info({ alertId, symbol: item.symbol }, "gap alert raised");
      }
      const profitable = scans.filter((s) => s.best?.profitable).length;
      logger.debug({ scanned: scans.length, profitable }, "gap scan finished");
    },
  };

  const deliver: ScheduledJob = {
    name: "nexus.deliver-alerts",
    intervalMs: 10_000,
    async run(signal) {
      const telegram = deps.telegram;
      if (!telegram) return;
      const pending = await store.pendingDeliveries(
        new Date(now().getTime() - DELIVERY_WINDOW_MS),
        DELIVERY_MAX_ATTEMPTS,
        10,
      );
      for (const alert of pending) {
        try {
          await telegram.sendHtml(formatAlertHtml(alert, deps.dashboardUrl), signal);
          await store.markDelivered(alert.id);
        } catch (error) {
          await store.markDeliveryFailed(
            alert.id,
            error instanceof Error ? error.message : "delivery failed",
          );
          logger.warn({ alertId: alert.id, err: error }, "telegram delivery failed");
          break;
        }
      }
    },
  };

  const brief: ScheduledJob = {
    name: "nexus.morning-brief",
    intervalMs: 60_000,
    async run(signal) {
      const at = now();
      if (at.getUTCHours() < deps.briefHourUtc) return;
      const date = at.toISOString().slice(0, 10);
      const dedupKey = `brief:${date}`;
      if (await store.hasAlert(dedupKey)) return;

      const since = new Date(at.getTime() - DAY_MS);
      const [runs, observations, watchlist, scans, points, alerts] = await Promise.all([
        store.listRuns(500),
        store.observationsSince(since),
        store.listWatchlist(),
        store.latestGapScans(),
        store.gapPointsSince(since),
        store.listAlerts(200),
      ]);
      const symbolOf = new Map(watchlist.map((w) => [w.mint, w.symbol]));
      const facts = buildBriefFacts({
        date,
        runs: runs
          .filter((r) => Date.parse(r.created_at) >= since.getTime())
          .map((r) => ({
            id: r.id,
            symbol: r.symbol,
            mint: r.mint,
            status: r.status,
            riskScore: r.risk_score,
            createdAt: r.created_at,
          })),
        observations: observations.map((o) => ({
          mint: o.mint,
          priceUsd: o.price_usd,
          liquidityUsd: o.liquidity_usd,
          fetchedAt: o.fetched_at,
        })),
        watchlist,
        gaps: scans.map((s) => ({
          symbol: symbolOf.get(s.mint) ?? s.mint,
          best: s.best,
          profitableScans24h: points.filter((p) => p.mint === s.mint && (p.profit_usd ?? 0) > 0.01)
            .length,
        })),
        alerts: alerts.filter((a) => Date.parse(a.created_at) >= since.getTime()),
      });
      const intro = await writeBriefIntro(deps.llm, facts, signal);
      const day = at.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
      const id = await store.insertAlert({
        kind: "brief",
        severity: "info",
        mint: null,
        symbol: null,
        title: `Morning brief · ${day}`,
        body: renderBrief(facts, intro?.intro ?? null),
        data: {
          facts,
          intro: intro?.intro ?? null,
          model: intro?.model ?? null,
          promptVersion: BRIEF_PROMPT_VERSION,
        },
        dedupKey,
      });
      if (id !== null)
        logger.info({ alertId: id, withIntro: intro !== null }, "morning brief published");
    },
  };

  const prune: ScheduledJob = {
    name: "nexus.prune",
    intervalMs: 3_600_000,
    async run() {
      await store.pruneObservations(new Date(now().getTime() - OBSERVATION_RETENTION_MS));
      await store.pruneGapScans(new Date(now().getTime() - GAP_RETENTION_MS));
      await store.pruneAlerts(new Date(now().getTime() - ALERT_RETENTION_MS));
    },
  };

  return [pollAndDetect, schedule, runner, scanGaps, deliver, brief, prune];
}
