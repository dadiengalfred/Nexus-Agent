import type { AgentStatus } from "@repo/contracts";
import { C, Card, MONO, Row, td, th, timeAgo, trunc } from "../components/ui/Shared.tsx";
import type { UiRun } from "../lib/runs.ts";

const shareColor = (pct: number) => (pct < 30 ? C.green : pct < 60 ? C.amber : C.red);

export default function HoldersPage({
  runs,
  status,
  isMobile,
  isPhone,
}: {
  runs: UiRun[];
  status: AgentStatus | null;
  isMobile: boolean;
  isPhone: boolean;
}) {
  const withHolders = runs.filter((r) => r.top10SharePct !== null);
  // Latest snapshot per token, highest concentration first.
  const byMint = new Map<string, UiRun>();
  for (const r of withHolders) byMint.set(r.mint, r);
  const latest = [...byMint.values()].sort(
    (a, b) => (b.top10SharePct ?? 0) - (a.top10SharePct ?? 0),
  );

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "minmax(0,1fr) 300px",
        gap: 16,
        alignItems: "start",
      }}
    >
      <Card
        title="Holder concentration"
        sub={`Latest on-chain snapshot per token, from Helius (${status?.cluster ?? "—"})`}
        pad={false}
      >
        <div style={{ overflowX: isPhone ? "hidden" : "auto" }}>
          {isPhone ? (
            <HoldersCompact rows={latest} />
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Token</th>
                  <th style={{ ...th, textAlign: "right" }}>Top-10 share</th>
                  <th style={{ ...th, textAlign: "right" }}>Largest account</th>
                  <th style={{ ...th, textAlign: "right" }}>Top-10 sell stress</th>
                  {!isMobile && <th style={th}>Largest token account</th>}
                  <th style={{ ...th, textAlign: "right" }}>Snapshot</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((r) => (
                  <tr key={r.mint}>
                    <td style={{ ...td, color: C.text, fontWeight: 600 }}>{r.symbol}</td>
                    <td
                      style={{ ...td, textAlign: "right", color: shareColor(r.top10SharePct ?? 0) }}
                    >
                      {(r.top10SharePct ?? 0).toFixed(1)}%
                    </td>
                    <td style={{ ...td, textAlign: "right" }}>
                      {r.topHolderSharePct === null ? "—" : `${r.topHolderSharePct.toFixed(1)}%`}
                    </td>
                    <td
                      style={{
                        ...td,
                        textAlign: "right",
                        color: r.stressImpactPct === null ? C.faint : C.red,
                      }}
                    >
                      {r.stressImpactPct === null ? "—" : `${r.stressImpactPct.toFixed(1)}%`}
                      <StressAlpha alpha={r.stressAlpha} />
                    </td>
                    {!isMobile && (
                      <td style={{ ...td, fontFamily: MONO, fontSize: 12, color: C.subtle }}>
                        {trunc(r.largestAccount, 8)}
                      </td>
                    )}
                    <td style={{ ...td, textAlign: "right", color: C.subtle }}>
                      {timeAgo(r.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {latest.length === 0 && (
            <div style={{ fontSize: 13, color: C.subtle, padding: "20px 16px" }}>
              No holder snapshots yet.
            </div>
          )}
        </div>
      </Card>
      <Card title="Reading these numbers">
        <Row label="Tokens measured" val={latest.length} />
        <Row label="Snapshots" val={withHolders.length} />
        <p style={{ fontSize: 12, color: C.subtle, lineHeight: 1.6, marginTop: 12 }}>
          Token accounts are not owners: the largest accounts are often DEX pools, exchange wallets
          or vesting contracts. The sell column is a modeled price impact, not an observation.
        </p>
      </Card>
    </div>
  );
}

/** The sell size behind a stress figure; it follows the settings each run used. */
function StressAlpha({ alpha, block = false }: { alpha: number | null; block?: boolean }) {
  if (alpha === null) return null;
  const text = `${Math.round(alpha * 100)}% sold`;
  return (
    <span style={{ display: block ? "block" : "inline", color: C.faint, fontSize: 12 }}>
      {block ? text : ` · ${text}`}
    </span>
  );
}

/** Phone layout: largest-account share moves under the top-10 share; account and time drop. */
function HoldersCompact({ rows }: { rows: UiRun[] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th style={th}>Token</th>
          <th style={{ ...th, textAlign: "right" }}>Top-10 · largest</th>
          <th style={{ ...th, textAlign: "right" }}>Sell stress</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.mint}>
            <td style={td}>
              <div style={{ color: C.text, fontWeight: 600 }}>{r.symbol}</div>
              <div style={{ color: C.faint, fontSize: 12 }}>{timeAgo(r.timestamp)}</div>
            </td>
            <td style={{ ...td, textAlign: "right" }}>
              <div style={{ color: shareColor(r.top10SharePct ?? 0) }}>
                {(r.top10SharePct ?? 0).toFixed(1)}%
              </div>
              <div style={{ color: C.faint, fontSize: 12 }}>
                {r.topHolderSharePct === null ? "—" : `${r.topHolderSharePct.toFixed(1)}%`}
              </div>
            </td>
            <td
              style={{
                ...td,
                textAlign: "right",
                color: r.stressImpactPct === null ? C.faint : C.red,
              }}
            >
              <div>{r.stressImpactPct === null ? "—" : `${r.stressImpactPct.toFixed(1)}%`}</div>
              <StressAlpha alpha={r.stressAlpha} block />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
