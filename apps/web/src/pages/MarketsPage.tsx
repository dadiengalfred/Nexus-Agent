import type { AgentStatus, MarketRow } from "@repo/contracts";
import {
  C,
  Card,
  changeColor,
  fmtChange,
  fmtPrice,
  RiskMeter,
  Row,
  riskLevelColor,
  riskLevelLabel,
  td,
  th,
  timeAgo,
} from "../components/ui/Shared.tsx";
import Sparkline from "../components/ui/Sparkline.tsx";
import { usd } from "../lib/runs.ts";

export default function MarketsPage({
  markets,
  status,
  isMobile,
  isPhone,
}: {
  markets: MarketRow[];
  status: AgentStatus | null;
  isMobile: boolean;
  isPhone: boolean;
}) {
  const totalLiquidity = markets.reduce((a, m) => a + (m.liquidityUsd ?? 0), 0);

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
        title="Watchlist markets"
        sub={`${markets.length} tokens · ${usd(totalLiquidity)} DEX liquidity · polled ${
          status?.lastPollAt ? timeAgo(Date.parse(status.lastPollAt)) : "—"
        }`}
        pad={false}
      >
        {isPhone ? (
          <MarketsCompact markets={markets} />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Token</th>
                  <th style={{ ...th, textAlign: "right" }}>Price</th>
                  <th style={{ ...th, textAlign: "right" }}>24h</th>
                  {!isMobile && <th style={th}>Trend</th>}
                  <th style={{ ...th, textAlign: "right" }}>Liquidity</th>
                  {!isMobile && <th style={{ ...th, textAlign: "right" }}>Volume 24h</th>}
                  {!isMobile && <th style={{ ...th, textAlign: "right" }}>Market cap</th>}
                  <th style={th}>Risk</th>
                </tr>
              </thead>
              <tbody>
                {markets.map((m) => (
                  <tr key={m.mint}>
                    <td style={td}>
                      <div style={{ color: C.text, fontWeight: 600 }}>{m.symbol}</div>
                      <div style={{ color: C.faint, fontSize: 12 }}>{m.name}</div>
                    </td>
                    <td style={{ ...td, textAlign: "right", color: C.text }}>
                      {fmtPrice(m.priceUsd)}
                    </td>
                    <td style={{ ...td, textAlign: "right", color: changeColor(m.changePct) }}>
                      {fmtChange(m.changePct)}
                    </td>
                    {!isMobile && (
                      <td style={td}>
                        {m.series.length > 1 ? (
                          <Sparkline
                            data={m.series}
                            color={changeColor(m.changePct)}
                            h={20}
                            w={80}
                          />
                        ) : (
                          <span style={{ color: C.faint }}>—</span>
                        )}
                      </td>
                    )}
                    <td style={{ ...td, textAlign: "right" }}>{usd(m.liquidityUsd)}</td>
                    {!isMobile && (
                      <td style={{ ...td, textAlign: "right" }}>{usd(m.volume24hUsd)}</td>
                    )}
                    {!isMobile && (
                      <td style={{ ...td, textAlign: "right" }}>{usd(m.marketCapUsd)}</td>
                    )}
                    <td style={td}>
                      <RiskMeter score={m.lastRiskScore} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ fontSize: 12, color: C.faint, padding: "10px 16px" }}>
          Prices from CoinGecko. The 24h change is measured over Nexus's own polling history.
        </div>
      </Card>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card title="Shock detector">
          <Row label="Window" val={status ? `${status.detector.windowMinutes} min` : "—"} />
          <Row label="Price shock" val={status ? `≥ ${status.detector.priceDropPct}% drop` : "—"} />
          <Row
            label="Liquidity shock"
            val={status ? `≥ ${status.detector.liquidityDropPct}% drop` : "—"}
          />
          <Row
            label="Scheduled runs"
            val={status ? `every ${Math.round(status.intervalMs / 60_000)} min` : "—"}
          />
          <Row label="Shocks detected" val={status?.eventsDetected ?? 0} />
        </Card>
        <Card title="Risk levels">
          {(status?.riskBands ?? []).map((b) => (
            <Row
              key={b.level}
              label={`${b.min}–${b.max}`}
              val={riskLevelLabel(b.level)}
              valCol={riskLevelColor(b.level)}
            />
          ))}
        </Card>
      </div>
    </div>
  );
}

/** Phone layout: liquidity moves under the symbol, the 24h change under the price. */
function MarketsCompact({ markets }: { markets: MarketRow[] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th style={th}>Token · liquidity</th>
          <th style={{ ...th, textAlign: "right" }}>Price · 24h</th>
          <th style={{ ...th, width: 96 }}>Risk</th>
        </tr>
      </thead>
      <tbody>
        {markets.map((m) => (
          <tr key={m.mint}>
            <td style={{ ...td, overflow: "hidden", textOverflow: "ellipsis" }}>
              <div style={{ color: C.text, fontWeight: 600 }}>{m.symbol}</div>
              <div style={{ color: C.faint, fontSize: 12 }}>{usd(m.liquidityUsd)}</div>
            </td>
            <td style={{ ...td, textAlign: "right" }}>
              <div style={{ color: C.text }}>{fmtPrice(m.priceUsd)}</div>
              <div style={{ color: changeColor(m.changePct), fontSize: 12 }}>
                {fmtChange(m.changePct)}
              </div>
            </td>
            <td style={td}>
              <RiskMeter score={m.lastRiskScore} compact />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
