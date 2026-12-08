import type { RunSummary } from "@repo/contracts";

/** A finished investigation, shaped for the dashboard components. */
export interface UiRun {
  id: number;
  uid: string;
  timestamp: number;
  riskScore: number;
  insight: string;
  symbol: string;
  mint: string;
  status: RunSummary["status"];
  trigger: RunSummary["trigger"];
  hasError: boolean;
  abstained: boolean;
  durationMs: number;
  priceUsd: number | null;
  liquidityUsd: number | null;
  top10SharePct: number | null;
  /** Modeled price impact of the largest mandatory top-10 sell (not observed). */
  stressImpactPct: number | null;
  /** Share of the top-10 balance sold in that scenario, 0–1. */
  stressAlpha: number | null;
  topHolderSharePct: number | null;
  largestAccount: string | null;
  topPool: string | null;
  topPoolName: string | null;
  slot: number | null;
  assessmentHash: string;
  model: string | null;
  calls: { coingecko: number; helius: number; llm: number; total: number };
}

/** API returns newest first; the UI wants oldest first so the latest bar is on the right. */
export function toUiRuns(rows: RunSummary[]): UiRun[] {
  return rows
    .filter((r) => r.status !== "queued" && r.status !== "running")
    .map((r): UiRun => {
      const calls = r.sourceCalls;
      return {
        id: r.id,
        uid: `run-${r.id}`,
        timestamp: Date.parse(r.finishedAt ?? r.createdAt),
        riskScore: r.riskScore ?? 0,
        insight: r.insight ?? (r.error ? `Error: ${r.failedPhase ?? "unknown"}` : ""),
        symbol: r.symbol,
        mint: r.mint,
        status: r.status,
        trigger: r.trigger,
        hasError: r.status === "failed",
        abstained: r.status === "abstained",
        durationMs: r.durationMs ?? 0,
        priceUsd: r.metrics?.priceUsd ?? null,
        liquidityUsd: r.metrics?.liquidityUsd ?? null,
        top10SharePct: r.metrics?.top10SharePct ?? null,
        stressImpactPct: r.metrics?.stressImpactPct ?? null,
        stressAlpha: r.metrics?.stressAlpha ?? null,
        topHolderSharePct: r.metrics?.topHolderSharePct ?? null,
        largestAccount: r.metrics?.largestAccount ?? null,
        topPool: r.metrics?.topPool?.address ?? null,
        topPoolName: r.metrics?.topPool?.name ?? null,
        slot: r.metrics?.slot ?? null,
        assessmentHash: r.assessmentHash ?? "",
        model: r.model,
        calls: { ...calls, total: calls.coingecko + calls.helius + calls.llm },
      };
    })
    .reverse();
}

export function usd(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return "$0";
  return `$${n.toPrecision(3)}`;
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

export const solscanToken = (mint: string) => `https://solscan.io/token/${mint}`;
export const solscanAccount = (address: string) => `https://solscan.io/account/${address}`;
export const explorerAddress = (address: string) =>
  `https://explorer.solana.com/address/${address}`;

export function exportJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportCsv(runs: UiRun[], filename: string): void {
  const header = [
    "id",
    "time",
    "symbol",
    "mint",
    "status",
    "trigger",
    "riskScore",
    "insight",
    "durationMs",
    "assessmentHash",
  ];
  const quote = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = runs.map((r) =>
    [
      r.id,
      new Date(r.timestamp).toISOString(),
      r.symbol,
      r.mint,
      r.status,
      r.trigger,
      r.riskScore,
      r.insight,
      r.durationMs,
      r.assessmentHash,
    ]
      .map(quote)
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
