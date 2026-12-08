import type { AgentStatus, Alert, GapRow, MarketRow } from "@repo/contracts";
import { type ReactNode, useEffect, useState } from "react";
import type { PageId } from "../components/layout/nav.ts";
import Bars from "../components/ui/Bars.tsx";
import BriefCard from "../components/ui/BriefCard.tsx";
import RunModal from "../components/ui/RunModal.tsx";
import {
  bareButton,
  C,
  Card,
  changeColor,
  fmtChange,
  fmtPct2,
  fmtPrice,
  LinkButton,
  Pill,
  RiskMeter,
  riskColor,
  riskLevel,
  statusPill,
  td,
  th,
  timeAgo,
} from "../components/ui/Shared.tsx";
import { api } from "../lib/api.ts";
import { type UiRun, usd } from "../lib/runs.ts";
import { severityColor } from "./AlertsPage.tsx";

export type RiskFilter = "low" | "medium" | "high" | "failed" | null;

interface OverviewProps {
  runs: UiRun[];
  filtered: UiRun[];
  search: string;
  setPage: (page: PageId) => void;
  status: AgentStatus | null;
  markets: MarketRow[];
  isMobile: boolean;
  isTablet: boolean;
  riskFilter: RiskFilter;
  setRiskFilter: (filter: RiskFilter) => void;
  alerts: Alert[];
}

const DAY_MS = 86_400_000;
const GAPS_INTERVAL = 60_000;

export default function OverviewPage({
  runs,
  filtered,
  search,
  setPage,
  status,
  markets,
  isMobile,
  isTablet,
  riskFilter,
  setRiskFilter,
  alerts,
}: OverviewProps) {
  const [selectedRun, setSelectedRun] = useState<UiRun | null>(null);
  const [gaps, setGaps] = useState<GapRow[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .gaps()
        .then((r) => alive && setGaps(r.rows))
        .catch(() => undefined);
    load();
    const t = setInterval(load, GAPS_INTERVAL);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const now = Date.now();
  const latestByMint = new Map<string, UiRun>();
  for (const r of runs) if (!r.hasError) latestByMint.set(r.mint, r);
  const gapByMint = new Map(gaps.map((g) => [g.mint, g]));

  const tokens = [...markets].sort(
    (a, b) => (b.lastRiskScore ?? -1) - (a.lastRiskScore ?? -1) || a.symbol.localeCompare(b.symbol),
  );
  const scoredTokens = tokens.filter((t) => t.lastRiskScore !== null);
  const top = scoredTokens[0] ?? null;
  const avgRisk = scoredTokens.length
    ? Math.round(scoredTokens.reduce((a, t) => a + (t.lastRiskScore ?? 0), 0) / scoredTokens.length)
    : null;
  const openGaps = gaps.filter((g) => (g.best?.netGapPct ?? 0) > 0);
  const widest = [...gaps].sort(
    (a, b) => (b.best?.grossGapPct ?? 0) - (a.best?.grossGapPct ?? 0),
  )[0];
  const runs24h = runs.filter((r) => now - r.timestamp <= DAY_MS);
  const recentAlerts = alerts.filter((a) => a.kind !== "brief");
  const alerts24h = recentAlerts.filter((a) => now - Date.parse(a.createdAt) <= DAY_MS);
  const latestBrief = alerts.find((a) => a.kind === "brief") ?? null;

  const counts = {
    low: runs.filter((r) => !r.hasError && riskLevel(r.riskScore) === "LOW").length,
    medium: runs.filter((r) => !r.hasError && riskLevel(r.riskScore) === "MEDIUM").length,
    high: runs.filter((r) => !r.hasError && riskLevel(r.riskScore) === "HIGH").length,
    failed: runs.filter((r) => r.hasError).length,
  };

  return (
    <>
      <Summary
        cells={[
          {
            label: "Highest risk",
            value: top ? (
              <>
                {top.symbol}{" "}
                <span style={{ color: riskColor(top.lastRiskScore ?? 0) }}>
                  {top.lastRiskScore}
                </span>
              </>
            ) : (
              "—"
            ),
            sub: `${scoredTokens.length} of ${tokens.length} tokens scored`,
          },
          {
            label: "Average risk",
            value:
              avgRisk === null ? "—" : <span style={{ color: riskColor(avgRisk) }}>{avgRisk}</span>,
            sub: "latest score per token",
          },
          {
            label: "Gaps above fees",
            value: `${openGaps.length} / ${gaps.length || tokens.length}`,
            sub: widest?.best
              ? `widest ${widest.symbol} ${widest.best.grossGapPct.toFixed(2)}%`
              : "",
          },
          {
            label: "Alerts, 24h",
            value: alerts24h.length,
            sub: alerts24h[0] ? `last ${timeAgo(Date.parse(alerts24h[0].createdAt))}` : "none",
          },
          {
            label: "Investigations, 24h",
            value: runs24h.length,
            sub: `${runs24h.filter((r) => r.hasError).length} failed`,
          },
        ]}
      />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "minmax(0,1fr) 360px",
          gap: 16,
          alignItems: "start",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <Card
            title="Watchlist"
            sub="Sorted by latest risk score. Select a token to open its latest investigation."
            action={<LinkButton onClick={() => setPage("markets")}>Markets →</LinkButton>}
            pad={false}
          >
            <div style={{ overflowX: isTablet ? "hidden" : "auto" }}>
              {isTablet ? (
                <WatchlistCompact
                  tokens={tokens}
                  latestByMint={latestByMint}
                  onOpen={setSelectedRun}
                />
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={th}>Token</th>
                      <th style={{ ...th, textAlign: "right" }}>Price</th>
                      <th style={{ ...th, textAlign: "right" }}>24h</th>
                      <th style={{ ...th, textAlign: "right" }}>Liquidity</th>
                      <th style={th}>Risk</th>
                      <th style={{ ...th, textAlign: "right" }}>Net gap</th>
                      <th style={{ ...th, textAlign: "right" }}>Checked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tokens.map((t) => {
                      const run = latestByMint.get(t.mint);
                      const gap = gapByMint.get(t.mint)?.best ?? null;
                      return (
                        <tr
                          key={t.mint}
                          tabIndex={run ? 0 : -1}
                          onClick={() => run && setSelectedRun(run)}
                          onKeyDown={(e) => e.key === "Enter" && run && setSelectedRun(run)}
                          style={{ cursor: run ? "pointer" : "default" }}
                        >
                          <td style={td}>
                            <span style={{ color: C.text, fontWeight: 600 }}>{t.symbol}</span>
                            <span style={{ color: C.faint, marginLeft: 8 }}>{t.name}</span>
                          </td>
                          <td style={{ ...td, textAlign: "right", color: C.text }}>
                            {fmtPrice(t.priceUsd)}
                          </td>
                          <td
                            style={{ ...td, textAlign: "right", color: changeColor(t.changePct) }}
                          >
                            {fmtChange(t.changePct)}
                          </td>
                          <td style={{ ...td, textAlign: "right" }}>{usd(t.liquidityUsd)}</td>
                          <td style={td}>
                            <RiskMeter score={t.lastRiskScore} />
                          </td>
                          <td
                            style={{
                              ...td,
                              textAlign: "right",
                              color: gap && gap.netGapPct > 0 ? C.green : C.faint,
                            }}
                          >
                            {gap ? fmtPct2(gap.netGapPct) : "—"}
                          </td>
                          <td style={{ ...td, textAlign: "right", color: C.subtle }}>
                            {run ? timeAgo(run.timestamp) : "never"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {tokens.length === 0 && (
                <div style={{ fontSize: 13, color: C.subtle, padding: "20px 16px" }}>
                  Waiting for the first market poll.
                </div>
              )}
            </div>
          </Card>

          <Card
            title="Investigations"
            sub="Risk score of each run, oldest to newest"
            action={<LinkButton onClick={() => setPage("runs")}>All runs →</LinkButton>}
          >
            <Bars
              runs={runs}
              highlightedRuns={filtered}
              isSearching={!!search || riskFilter !== null}
            />
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", margin: "12px 0 6px" }}>
              {(
                [
                  ["low", "Low", C.green],
                  ["medium", "Medium", C.amber],
                  ["high", "High", C.red],
                  ["failed", "Failed", C.dim],
                ] as const
              ).map(([k, label, col]) => {
                const active = riskFilter === k;
                return (
                  <button
                    type="button"
                    key={k}
                    onClick={() => setRiskFilter(active ? null : k)}
                    aria-pressed={active}
                    style={{
                      ...bareButton,
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 9px",
                      borderRadius: 6,
                      fontSize: 12,
                      background: active ? C.card2 : "transparent",
                      border: `1px solid ${active ? C.border : "transparent"}`,
                      color: active ? C.text : C.subtle,
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: col }} />
                    {label}
                    <span style={{ color: C.faint }}>{counts[k]}</span>
                  </button>
                );
              })}
            </div>
            {[...filtered]
              .slice(-6)
              .reverse()
              .map((r) => (
                <RunLine key={r.uid} run={r} stacked={isTablet} onOpen={() => setSelectedRun(r)} />
              ))}
            {filtered.length === 0 && (
              <div style={{ fontSize: 13, color: C.subtle, padding: "12px 0" }}>
                {runs.length === 0
                  ? "No investigations yet. The agent starts one on its schedule."
                  : "No runs match this filter."}
              </div>
            )}
          </Card>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <BriefCard brief={latestBrief} onOpen={() => setPage("alerts")} />
          <Card
            title="Recent alerts"
            action={<LinkButton onClick={() => setPage("alerts")}>All →</LinkButton>}
          >
            {recentAlerts.length === 0 ? (
              <div style={{ fontSize: 13, color: C.subtle, lineHeight: 1.6 }}>
                No gap, shock or risk alerts in the last 7 days. They also post to Telegram.
              </div>
            ) : (
              recentAlerts.slice(0, 5).map((a) => (
                <div
                  key={a.id}
                  style={{ padding: "8px 0", borderBottom: `1px solid ${C.border2}` }}
                >
                  <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: severityColor(a),
                        flexShrink: 0,
                        transform: "translateY(-1px)",
                      }}
                    />
                    <span style={{ fontSize: 13, color: C.text, flex: 1 }}>{a.title}</span>
                    <span style={{ fontSize: 12, color: C.faint, whiteSpace: "nowrap" }}>
                      {timeAgo(Date.parse(a.createdAt))}
                    </span>
                  </div>
                </div>
              ))
            )}
          </Card>
          {status && (
            <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.7, padding: "0 4px" }}>
              Slot {status.slot?.toLocaleString() ?? "—"} · SOL {usd(status.solPriceUsd)} · markets
              polled {status.lastPollAt ? timeAgo(Date.parse(status.lastPollAt)) : "—"}
            </div>
          )}
        </div>
      </div>

      <RunModal run={selectedRun} onClose={() => setSelectedRun(null)} isPhone={isTablet} />
    </>
  );
}

function Summary({ cells }: { cells: { label: string; value: ReactNode; sub: string }[] }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        marginBottom: 16,
        overflow: "hidden",
      }}
    >
      {cells.map((c) => (
        <div
          key={c.label}
          style={{
            // Wrapped cells stretch to fill their row; the shadow draws dividers that the
            // container clips at its outer edges, so no cell needs to know its position.
            flex: "1 1 150px",
            padding: "14px 16px",
            boxShadow: `-1px -1px 0 ${C.border2}`,
            minWidth: 0,
          }}
        >
          <div style={{ fontSize: 12, color: C.subtle, marginBottom: 6 }}>{c.label}</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: C.text, lineHeight: 1.2 }}>
            {c.value}
          </div>
          <div
            style={{
              fontSize: 12,
              color: C.faint,
              marginTop: 4,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {c.sub || " "}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Phone layout: three columns that fit a 320px screen. Price and 24h change share a cell, and
 * liquidity and net gap are left to the Markets and Gap Scanner pages.
 */
function WatchlistCompact({
  tokens,
  latestByMint,
  onOpen,
}: {
  tokens: MarketRow[];
  latestByMint: Map<string, UiRun>;
  onOpen: (run: UiRun) => void;
}) {
  const cell = { ...td, padding: "10px 12px" };
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th style={th}>Token</th>
          <th style={{ ...th, textAlign: "right" }}>Price · 24h</th>
          <th style={{ ...th, width: 96 }}>Risk</th>
        </tr>
      </thead>
      <tbody>
        {tokens.map((t) => {
          const run = latestByMint.get(t.mint);
          return (
            <tr
              key={t.mint}
              tabIndex={run ? 0 : -1}
              onClick={() => run && onOpen(run)}
              onKeyDown={(e) => e.key === "Enter" && run && onOpen(run)}
              style={{ cursor: run ? "pointer" : "default" }}
            >
              <td style={{ ...cell, overflow: "hidden", textOverflow: "ellipsis" }}>
                <div style={{ color: C.text, fontWeight: 600 }}>{t.symbol}</div>
                <div style={{ color: C.faint, fontSize: 12 }}>
                  {run ? timeAgo(run.timestamp) : "not checked"}
                </div>
              </td>
              <td style={{ ...cell, textAlign: "right" }}>
                <div style={{ color: C.text }}>{fmtPrice(t.priceUsd)}</div>
                <div style={{ color: changeColor(t.changePct), fontSize: 12 }}>
                  {fmtChange(t.changePct)}
                </div>
              </td>
              <td style={cell}>
                <RiskMeter score={t.lastRiskScore} compact />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** On phones (`stacked`) the finding moves to its own line instead of being cut to a few letters. */
function RunLine({ run, stacked, onOpen }: { run: UiRun; stacked: boolean; onOpen: () => void }) {
  const st = statusPill(run.status);
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{
        ...bareButton,
        width: "100%",
        display: "grid",
        gridTemplateColumns: stacked
          ? "44px minmax(0,1fr) auto auto"
          : "52px 64px minmax(0,1fr) auto auto",
        alignItems: "center",
        gap: stacked ? "4px 10px" : 12,
        padding: "9px 0",
        borderTop: `1px solid ${C.border2}`,
        fontSize: 13,
      }}
    >
      <span style={{ color: C.faint }}>#{run.id}</span>
      <span style={{ color: C.text, fontWeight: 600 }}>{run.symbol}</span>
      {!stacked && (
        <span
          style={{
            color: C.subtle,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {run.insight || "—"}
        </span>
      )}
      {run.hasError ? (
        <Pill col={st.col}>{st.label}</Pill>
      ) : (
        <span style={{ color: riskColor(run.riskScore), fontWeight: 600 }}>{run.riskScore}</span>
      )}
      <span style={{ color: C.faint, fontSize: 12, width: 56, textAlign: "right" }}>
        {timeAgo(run.timestamp)}
      </span>
      {stacked && (
        <span
          style={{
            gridColumn: "2 / -1",
            color: C.subtle,
            fontSize: 12,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {run.insight || "—"}
        </span>
      )}
    </button>
  );
}
