import type { GapReport, GapRow } from "@repo/contracts";
import { Fragment, useEffect, useState } from "react";
import {
  C,
  Card,
  dexName,
  fmtPct2,
  fmtPrice,
  Pill,
  Row,
  td,
  th,
  timeAgo,
} from "../components/ui/Shared.tsx";
import Sparkline from "../components/ui/Sparkline.tsx";
import { api } from "../lib/api.ts";
import { solscanAccount, usd } from "../lib/runs.ts";

const REFRESH_MS = 30_000;

export default function GapsPage({ isMobile, isPhone }: { isMobile: boolean; isPhone: boolean }) {
  const [report, setReport] = useState<GapReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const next = await api.gaps();
        if (live) {
          setReport(next);
          setError(null);
        }
      } catch {
        if (live) setError("Could not load the gap scan.");
      }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const rows = [...(report?.rows ?? [])].sort(
    (a, b) => (b.best?.netGapPct ?? -99) - (a.best?.netGapPct ?? -99),
  );
  const profitable = rows.filter((r) => r.best?.profitable);
  const lastScan = report?.provenance ? timeAgo(Date.parse(report.provenance.fetchedAt)) : "—";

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
        title="Cross-pool price gaps"
        sub={`${profitable.length} of ${rows.length} tokens have a gap above fees · scanned ${lastScan}`}
        pad={false}
      >
        {error && <div style={{ color: C.red, fontSize: 13, padding: "12px 16px" }}>{error}</div>}
        {!report && !error && (
          <div style={{ fontSize: 13, color: C.subtle, padding: "20px 16px" }}>Loading…</div>
        )}
        {report && rows.every((r) => r.scannedAt === null) && (
          <div style={{ fontSize: 13, color: C.subtle, padding: "20px 16px" }}>
            The first scan runs within 2 minutes of the worker starting.
          </div>
        )}
        {rows.length > 0 && (
          <div style={{ overflowX: isPhone ? "hidden" : "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                tableLayout: isPhone ? "fixed" : "auto",
              }}
            >
              <thead>
                {isPhone ? (
                  <tr>
                    <th style={th}>Token</th>
                    <th style={{ ...th, textAlign: "right" }}>Gap · after fees</th>
                    <th style={{ ...th, textAlign: "right", width: 92 }}>Modeled</th>
                  </tr>
                ) : (
                  <tr>
                    <th style={th}>Token</th>
                    <th style={th}>Buy → sell</th>
                    {!isMobile && <th style={th}>24h</th>}
                    <th style={{ ...th, textAlign: "right" }}>Gap</th>
                    <th style={{ ...th, textAlign: "right" }}>After fees</th>
                    <th style={{ ...th, textAlign: "right" }}>Modeled</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {rows.map((r) => (
                  <GapLine
                    key={r.mint}
                    row={r}
                    isMobile={isMobile}
                    isPhone={isPhone}
                    open={open === r.mint}
                    toggle={() => setOpen(open === r.mint ? null : r.mint)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ fontSize: 12, color: C.faint, padding: "10px 16px" }}>
          Observed at the last scan; a gap may already be closed. Select a token to see its pools.
        </div>
      </Card>

      {report && (
        <Card title="Method">
          <Row label="Model" val={report.model} />
          <Row label="Pools included" val={`≥ ${usd(report.minReserveUsd)} liquidity`} />
          <Row label="Activity" val={`≥ ${report.minTx24h} trades / 24h`} />
          <ul
            style={{
              fontSize: 12,
              color: C.subtle,
              lineHeight: 1.6,
              margin: "12px 0 0 16px",
              display: "grid",
              gap: 4,
            }}
          >
            {report.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
            <li>Pool data from CoinGecko.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}

function GapLine({
  row,
  isMobile,
  isPhone,
  open,
  toggle,
}: {
  row: GapRow;
  isMobile: boolean;
  isPhone: boolean;
  open: boolean;
  toggle: () => void;
}) {
  const best = row.best;
  const cols = isPhone ? 3 : isMobile ? 5 : 6;
  const route = best ? (
    <>
      {dexName(best.buy.dex)} {fmtPrice(best.buy.priceUsd)}
      <span style={{ color: C.faint }}> → </span>
      {dexName(best.sell.dex)} {fmtPrice(best.sell.priceUsd)}
    </>
  ) : (
    <span style={{ color: C.faint }}>
      {row.scannedAt ? "Fewer than two liquid pools" : "Not scanned yet"}
    </span>
  );
  const netColor = best && best.netGapPct > 0 ? C.green : C.faint;
  return (
    <Fragment>
      <tr
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => e.key === "Enter" && toggle()}
        aria-expanded={open}
        style={{ cursor: "pointer" }}
      >
        <td style={td}>
          <div style={{ color: C.text, fontWeight: 600 }}>{row.symbol}</div>
          <div style={{ fontSize: 12, color: C.faint }}>
            {row.pools.length} of {row.poolsScanned} pools
          </div>
        </td>
        {isPhone ? (
          <>
            <td style={{ ...td, textAlign: "right" }}>
              <div style={{ color: C.text }}>{best ? `${best.grossGapPct.toFixed(2)}%` : "—"}</div>
              <div style={{ fontSize: 12, color: netColor }}>
                {best ? `${fmtPct2(best.netGapPct)} net` : ""}
              </div>
            </td>
            <td style={{ ...td, textAlign: "right" }}>
              {best?.profitable ? (
                <>
                  <div style={{ color: C.green }}>{usd(best.profitUsd)}</div>
                  <div style={{ fontSize: 12, color: C.faint }}>on {usd(best.sizeUsd)}</div>
                </>
              ) : (
                <span style={{ color: C.faint }}>—</span>
              )}
            </td>
          </>
        ) : (
          <td style={{ ...td, whiteSpace: "normal" }}>{route}</td>
        )}
        {!isPhone && (
          <>
            {!isMobile && (
              <td style={td}>
                {row.series.length > 1 ? <Sparkline data={row.series} h={18} w={72} /> : null}
              </td>
            )}
            <td style={{ ...td, textAlign: "right", color: C.text }}>
              {best ? `${best.grossGapPct.toFixed(2)}%` : "—"}
            </td>
            <td style={{ ...td, textAlign: "right", color: netColor }}>
              {best ? fmtPct2(best.netGapPct) : "—"}
            </td>
            <td style={{ ...td, textAlign: "right" }}>
              {best?.profitable ? (
                <span style={{ color: C.green }}>
                  {usd(best.profitUsd)}
                  <span style={{ color: C.faint }}> on {usd(best.sizeUsd)}</span>
                </span>
              ) : (
                <span style={{ color: C.faint }}>—</span>
              )}
            </td>
          </>
        )}
      </tr>
      {open && (
        <tr>
          <td colSpan={cols} style={{ ...td, whiteSpace: "normal", background: C.card2 }}>
            {isPhone && <p style={{ fontSize: 13, color: C.text, marginBottom: 8 }}>{route}</p>}
            {best && (
              <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 10 }}>
                {best.profitable
                  ? `Best modeled size ${usd(best.sizeUsd)} for about ${usd(best.profitUsd)}; larger trades close the gap.`
                  : "Fees are larger than the gap, so no trade size is profitable."}{" "}
                Above fees in {row.profitableScans24h} of {row.scans24h} scans over 24h.
              </p>
            )}
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                {row.pools.map((p) => {
                  const role =
                    p.address === best?.buy.address
                      ? "Buy"
                      : p.address === best?.sell.address
                        ? "Sell"
                        : null;
                  const cell = {
                    ...td,
                    padding: "7px 8px",
                    borderBottom: "none",
                    whiteSpace: "normal" as const,
                  };
                  return (
                    <tr key={p.address}>
                      <td style={cell}>
                        <a
                          href={solscanAccount(p.address)}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: C.text, textDecoration: "none" }}
                        >
                          {p.name}
                        </a>
                        <span style={{ color: C.faint }}> · {dexName(p.dex)}</span>
                      </td>
                      {!isMobile && (
                        <td style={{ ...cell, color: C.subtle }}>
                          {usd(p.reserveUsd)} · fee {p.feePct}% · {p.tx24h} trades
                        </td>
                      )}
                      <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
                        {role && (
                          <span style={{ marginRight: 8 }}>
                            <Pill col={role === "Buy" ? C.green : C.blue}>{role}</Pill>
                          </span>
                        )}
                        <span style={{ color: C.text }}>{fmtPrice(p.priceUsd)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </Fragment>
  );
}
