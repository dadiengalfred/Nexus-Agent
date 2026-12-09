import { z } from "zod";
import { Provenance, SolanaAddress } from "./common.ts";
import { NexusSettings, RiskBand } from "./settings.ts";

export const InvestigationStatus = z.enum([
  "queued",
  "running",
  "published",
  "abstained",
  "failed",
]);
export type InvestigationStatus = z.infer<typeof InvestigationStatus>;

export const InvestigationTrigger = z.enum(["scheduled", "shock", "manual"]);
export type InvestigationTrigger = z.infer<typeof InvestigationTrigger>;

/** Ordered phases of one investigation; the dashboard renders them as a progress strip. */
export const AGENT_PHASES = [
  "market",
  "liquidity",
  "holders",
  "scoring",
  "scenarios",
  "analysis",
  "validate",
  "publish",
] as const;
export const AgentPhase = z.enum(AGENT_PHASES);
export type AgentPhase = z.infer<typeof AgentPhase>;

export const TraceSource = z.enum(["coingecko", "helius", "llm", "nexus"]);
export type TraceSource = z.infer<typeof TraceSource>;

/** One tool/provider call made during an investigation. Never contains model reasoning. */
export const ToolTraceEntry = z.object({
  tool: z.string(),
  source: TraceSource,
  phase: AgentPhase,
  ok: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  at: z.iso.datetime(),
  /** Short, user-facing summary of what was returned or why it failed. */
  detail: z.string(),
  evidenceId: z.string().nullable(),
  /** True when the LLM chose this call; false for mandatory calls made by the runner. */
  byAgent: z.boolean(),
});
export type ToolTraceEntry = z.infer<typeof ToolTraceEntry>;

export const Evidence = z.object({
  id: z.string(),
  kind: z.enum(["market", "pools", "holders", "history", "scenarios"]),
  mint: z.string(),
  summary: z.string(),
  provenance: Provenance,
  data: z.unknown(),
});
export type Evidence = z.infer<typeof Evidence>;

export const RiskComponent = z.object({
  key: z.enum(["concentration", "liquidity", "volatility", "sellPressure", "turnover"]),
  label: z.string(),
  /** Measured input, formatted for display, or null when not covered by data. */
  value: z.string().nullable(),
  points: z.number(),
  maxPoints: z.number(),
  evidenceId: z.string().nullable(),
});
export type RiskComponent = z.infer<typeof RiskComponent>;

export const Mechanism = z.enum(["ownership", "liquidity", "market", "unknown"]);
export type Mechanism = z.infer<typeof Mechanism>;

export const Claim = z.object({
  text: z.string().min(1).max(400),
  evidenceIds: z.array(z.string()).min(1).max(6),
});

export const Hypothesis = Claim.extend({ mechanism: Mechanism });

/** The structured part of an assessment the LLM is asked to produce. */
export const AgentFindings = z.object({
  insight: z.string().min(1).max(220),
  observations: z.array(Claim).min(1).max(6),
  hypotheses: z.array(Hypothesis).max(4),
  counterevidence: z.array(Claim).max(4),
  limitations: z.array(z.string().min(1).max(300)).max(6),
});
export type AgentFindings = z.infer<typeof AgentFindings>;

/** One modeled outcome. Conditional on its assumptions; never an observation or a forecast. */
export const ScenarioResult = z.object({
  /** Fraction of the top-10 token accounts' balance sold; 0 is the no-response baseline. */
  alpha: z.number().min(0).max(1),
  label: z.string(),
  soldTokens: z.number(),
  soldUsd: z.number(),
  priceImpactPct: z.number(),
  priceAfterUsd: z.number(),
  proceedsUsd: z.number(),
  liquidityAfterUsd: z.number(),
});
export type ScenarioResult = z.infer<typeof ScenarioResult>;

export const ScenarioSet = z.object({
  evidenceId: z.string(),
  model: z.string(),
  priceUsd: z.number(),
  liquidityUsd: z.number(),
  top10Tokens: z.number(),
  /** USD sell size that moves the modeled price by 10%. */
  absorbable10PctUsd: z.number(),
  results: z.array(ScenarioResult).min(1),
  assumptions: z.array(z.string()),
});
export type ScenarioSet = z.infer<typeof ScenarioSet>;

export const Assessment = z.object({
  mint: z.string(),
  symbol: z.string(),
  riskScore: z.number().int().min(0).max(100),
  /** Share of the risk model's points that real data covered, 0–1. */
  coverage: z.number().min(0).max(1),
  components: z.array(RiskComponent),
  findings: AgentFindings.nullable(),
  abstainReason: z.string().nullable(),
  /** The agent's narrative failed or was rejected; the score is still deterministic. */
  agentAvailable: z.boolean(),
  model: z.string().nullable(),
  promptVersion: z.string(),
  evidenceIds: z.array(z.string()),
  /** Mandatory baseline + contrasting set first, then any the agent requested. */
  scenarios: z.array(ScenarioSet).default([]),
  /** `nexus_settings` version the score was computed with; null before settings were stored. */
  settingsVersion: z.number().int().nullable().default(null),
  issuedAt: z.iso.datetime(),
  disclaimer: z.string(),
});
export type Assessment = z.infer<typeof Assessment>;

/** Headline numbers recorded with each run, for tables and sparklines. */
export const RunMetrics = z.object({
  priceUsd: z.number().nullable(),
  liquidityUsd: z.number().nullable(),
  volume24hUsd: z.number().nullable(),
  marketCapUsd: z.number().nullable(),
  priceChange24hPct: z.number().nullable(),
  top10SharePct: z.number().nullable(),
  topHolderSharePct: z.number().nullable(),
  topPool: z
    .object({ address: z.string(), name: z.string(), dex: z.string().nullable() })
    .nullable(),
  largestAccount: z.string().nullable(),
  slot: z.number().int().nullable(),
  /** Modeled price impact of the strongest mandatory scenario. */
  stressImpactPct: z.number().nullable().default(null),
  /** Fraction of the top-10 balance sold in that scenario (from the stored settings). */
  stressAlpha: z.number().nullable().default(null),
});
export type RunMetrics = z.infer<typeof RunMetrics>;

export const SourceCalls = z.object({
  coingecko: z.number().int(),
  helius: z.number().int(),
  llm: z.number().int(),
});
export type SourceCalls = z.infer<typeof SourceCalls>;

export const RunSummary = z.object({
  id: z.number().int(),
  status: InvestigationStatus,
  trigger: InvestigationTrigger,
  mint: z.string(),
  symbol: z.string(),
  phase: AgentPhase.nullable(),
  riskScore: z.number().int().nullable(),
  insight: z.string().nullable(),
  metrics: RunMetrics.nullable(),
  sourceCalls: SourceCalls,
  assessmentHash: z.string().nullable(),
  model: z.string().nullable(),
  error: z.string().nullable(),
  failedPhase: z.string().nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  durationMs: z.number().int().nullable(),
});
export type RunSummary = z.infer<typeof RunSummary>;

export const RunDetail = RunSummary.extend({
  assessment: Assessment.nullable(),
  toolTrace: z.array(ToolTraceEntry),
  evidence: z.array(Evidence.omit({ data: true })),
});
export type RunDetail = z.infer<typeof RunDetail>;

export const ServiceStats = z.object({
  calls: z.number().int(),
  failures: z.number().int(),
  avgLatencyMs: z.number().int().nullable(),
  /** Distinct tools that actually called this source in the sampled runs. */
  tools: z.array(z.string()).default([]),
});
export type ServiceStats = z.infer<typeof ServiceStats>;

export const AgentTool = z.object({
  name: z.string(),
  source: z.enum(["coingecko", "helius", "nexus"]),
  description: z.string(),
});
export type AgentTool = z.infer<typeof AgentTool>;

export const AgentStatus = z.object({
  running: z.boolean(),
  activeRun: z
    .object({ id: z.number().int(), symbol: z.string(), phase: AgentPhase.nullable() })
    .nullable(),
  totalRuns: z.number().int(),
  intervalMs: z.number().int(),
  nextScheduledAt: z.iso.datetime().nullable(),
  lastPollAt: z.iso.datetime().nullable(),
  watchlistSize: z.number().int(),
  eventsDetected: z.number().int(),
  cluster: z.enum(["mainnet", "devnet"]),
  slot: z.number().int().nullable(),
  solPriceUsd: z.number().nullable(),
  coingeckoPlan: z.enum(["demo", "pro"]),
  model: z.string(),
  llmProvider: z.string(),
  /** Model used when the primary fails; null when no fallback is configured. */
  fallbackModel: z.string().nullable(),
  fallbackProvider: z.string().nullable(),
  promptVersion: z.string(),
  services: z.object({ coingecko: ServiceStats, helius: ServiceStats, llm: ServiceStats }),
  manualCooldownMs: z.number().int(),
  detector: NexusSettings.shape.detector,
  riskBands: z.array(RiskBand),
  settingsVersion: z.number().int(),
  /** The exact tool definitions the model is given. */
  tools: z.array(AgentTool),
});
export type AgentStatus = z.infer<typeof AgentStatus>;

export const MarketRow = z.object({
  mint: z.string(),
  symbol: z.string(),
  name: z.string(),
  priceUsd: z.number().nullable(),
  liquidityUsd: z.number().nullable(),
  volume24hUsd: z.number().nullable(),
  marketCapUsd: z.number().nullable(),
  /** Change versus the oldest observation inside the last 24h of our own polling. */
  changePct: z.number().nullable(),
  series: z.array(z.number()),
  fetchedAt: z.iso.datetime().nullable(),
  lastRiskScore: z.number().int().nullable(),
});
export type MarketRow = z.infer<typeof MarketRow>;

export const ManualRunRequest = z.object({ mint: z.string().optional() });
export type ManualRunRequest = z.infer<typeof ManualRunRequest>;

// ── Position Check (separate from investigations) ──────────────────────────────

export const PositionQuery = z.object({
  mint: SolanaAddress,
  amountUsd: z.coerce.number().positive().max(1_000_000_000),
});
export type PositionQuery = z.infer<typeof PositionQuery>;

export const PositionCheck = z.object({
  token: z.object({ mint: z.string(), symbol: z.string(), name: z.string() }),
  market: z.object({
    priceUsd: z.number(),
    liquidityUsd: z.number(),
    fetchedAt: z.string(),
    /** True when the last poll is older than the freshness window. */
    stale: z.boolean(),
    provenance: Provenance,
  }),
  amountUsd: z.number(),
  buy: z.object({
    tokensReceived: z.number(),
    valueAtMarkUsd: z.number(),
    costPct: z.number(),
    priceImpactPct: z.number(),
  }),
  exit: z.object({
    proceedsUsd: z.number(),
    costPct: z.number(),
    priceImpactPct: z.number(),
  }),
  /** Buy, then sell after the pool returns to today's price: both legs' fees and slippage. */
  roundTripUsd: z.number(),
  sizes: z.array(
    z.object({ slippagePct: z.number(), maxBuyUsd: z.number(), maxSellUsd: z.number() }),
  ),
  liquidityGrade: z.enum(["deep", "moderate", "thin"]),
  stress: z
    .object({ runId: z.number(), impactPct: z.number(), positionAfterUsd: z.number() })
    .nullable(),
  model: z.string(),
  feePct: z.number(),
  assumptions: z.array(z.string()),
});
export type PositionCheck = z.infer<typeof PositionCheck>;

// ── Gap Scanner (separate from investigations) ─────────────────────────────────

export const GapPool = z.object({
  address: z.string(),
  name: z.string(),
  dex: z.string(),
  priceUsd: z.number(),
  reserveUsd: z.number(),
  tx24h: z.number(),
  feePct: z.number(),
});
export type GapPool = z.infer<typeof GapPool>;

export const GapOpportunity = z.object({
  buy: GapPool,
  sell: GapPool,
  grossGapPct: z.number(),
  /** Gap left after both pools' fees, before slippage. */
  netGapPct: z.number(),
  profitable: z.boolean(),
  /** Trade size (USD into the cheap pool) that maximises modeled profit; 0 when none. */
  sizeUsd: z.number(),
  profitUsd: z.number(),
});
export type GapOpportunity = z.infer<typeof GapOpportunity>;

export const GapRow = z.object({
  mint: z.string(),
  symbol: z.string(),
  name: z.string(),
  scannedAt: z.string().nullable(),
  poolsScanned: z.number(),
  pools: z.array(GapPool),
  best: GapOpportunity.nullable(),
  /** Gross gap % per scan over the last 24h, oldest first. */
  series: z.array(z.number()),
  profitableScans24h: z.number(),
  scans24h: z.number(),
});
export type GapRow = z.infer<typeof GapRow>;

export const GapReport = z.object({
  rows: z.array(GapRow),
  model: z.string(),
  minReserveUsd: z.number(),
  minTx24h: z.number(),
  assumptions: z.array(z.string()),
  provenance: Provenance.nullable(),
});
export type GapReport = z.infer<typeof GapReport>;

// ── Alerts ─────────────────────────────────────────────────────────────────────

export const AlertKind = z.enum(["gap", "shock", "risk", "brief"]);
export type AlertKind = z.infer<typeof AlertKind>;
export const AlertSeverity = z.enum(["info", "notice", "warning"]);
export type AlertSeverity = z.infer<typeof AlertSeverity>;

export const Alert = z.object({
  id: z.number(),
  kind: AlertKind,
  severity: AlertSeverity,
  mint: z.string().nullable(),
  symbol: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  data: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type Alert = z.infer<typeof Alert>;

export const AlertsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  kind: AlertKind.optional(),
});

// ── Morning brief ──────────────────────────────────────────────────────────────

/** Facts behind a morning brief; stored in the brief alert's `data.facts`. */
export const BriefFacts = z.object({
  date: z.string(),
  investigations: z.object({
    total: z.number(),
    published: z.number(),
    abstained: z.number(),
    failed: z.number(),
    inProgress: z.number().default(0),
  }),
  highestRisk: z.object({ symbol: z.string(), score: z.number(), runId: z.number() }).nullable(),
  riskChanges: z.array(z.object({ symbol: z.string(), from: z.number(), to: z.number() })),
  movers: z.array(
    z.object({
      symbol: z.string(),
      priceChangePct: z.number(),
      liquidityChangePct: z.number().nullable(),
    }),
  ),
  widestGap: z
    .object({ symbol: z.string(), grossGapPct: z.number(), profitUsd: z.number() })
    .nullable(),
  tokensWithOpenGap: z.number(),
  alerts: z.object({ gap: z.number(), shock: z.number(), risk: z.number() }),
});
export type BriefFacts = z.infer<typeof BriefFacts>;

export const BriefData = z.object({
  facts: BriefFacts,
  intro: z.string().nullable(),
  model: z.string().nullable(),
  promptVersion: z.string(),
});
export type BriefData = z.infer<typeof BriefData>;
