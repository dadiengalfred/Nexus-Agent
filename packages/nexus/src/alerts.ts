import {
  type AlertKind,
  type AlertSeverity,
  type NexusSettings,
  riskBandsOf,
  riskLevelOf,
} from "@repo/contracts";
import { escapeHtml } from "@repo/providers";

/** Alert content before it is stored; the worker adds mint, symbol and the dedup key. */
export interface AlertText {
  severity: AlertSeverity;
  title: string;
  body: string;
}

export function describeShock(
  symbol: string,
  event: { kind: "price_drop" | "liquidity_drop"; changePct: number; windowMinutes: number },
  runId: number | null,
): AlertText {
  const what = event.kind === "price_drop" ? "price" : "DEX liquidity";
  const change = `${event.changePct.toFixed(1)}%`;
  return {
    severity: "warning",
    title: `${symbol} ${what} ${change} in ${event.windowMinutes} min`,
    body:
      `Nexus saw ${symbol} ${what} move ${change} over ${event.windowMinutes} minutes of CoinGecko ` +
      `on-chain data. ${runId === null ? "An investigation is already running." : `Investigation #${runId} was queued to check holders and liquidity.`}`,
  };
}

/**
 * A risk alert when a token moves into HIGH or jumps sharply between investigations. Returns null
 * when the change is not worth interrupting anyone for.
 */
export function describeRiskChange(
  symbol: string,
  previous: { runId: number; score: number } | null,
  current: { runId: number; score: number; insight: string | null },
  settings: Pick<NexusSettings, "bands" | "alerts">,
): AlertText | null {
  if (!previous) return null;
  const delta = current.score - previous.score;
  const high = settings.bands.highFrom;
  const intoHigh = current.score >= high && previous.score < high;
  if (!intoHigh && delta < settings.alerts.riskJumpPoints) return null;
  const level = riskLevelOf(current.score, riskBandsOf(settings.bands));
  return {
    severity: intoHigh ? "warning" : "notice",
    title: `${symbol} risk ${previous.score} → ${current.score} (${level})`,
    body:
      `Investigation #${current.runId} scored ${symbol} ${current.score}/100, up ${delta} from ` +
      `#${previous.runId}.${current.insight ? ` ${current.insight}` : ""}`,
  };
}

const KIND_ICON: Record<AlertKind, string> = { gap: "⇄", shock: "⚠️", risk: "📈", brief: "☀️" };

/** Telegram HTML for an alert. Everything not written here is escaped (pool and token names are chain data). */
export function formatAlertHtml(
  alert: { kind: AlertKind; title: string; body: string },
  dashboardUrl: string | null,
): string {
  const lines = [
    `${KIND_ICON[alert.kind]} <b>${escapeHtml(alert.title)}</b>`,
    "",
    escapeHtml(alert.body),
  ];
  if (dashboardUrl) lines.push("", `<a href="${escapeHtml(dashboardUrl)}">Open Nexus</a>`);
  lines.push("", "<i>Observed data, not financial advice.</i>");
  return lines.join("\n");
}
