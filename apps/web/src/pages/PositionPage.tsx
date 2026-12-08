import type { MarketRow, PositionCheck } from "@repo/contracts";
import { useEffect, useState } from "react";
import { C, Card, fmtPrice, Pill, Row, timeAgo } from "../components/ui/Shared.tsx";
import { ApiRequestError, api } from "../lib/api.ts";
import { usd } from "../lib/runs.ts";

const PRESETS = [100, 1_000, 10_000, 100_000];

const GRADE = {
  deep: { col: C.green, text: "Deep liquidity for this size" },
  moderate: { col: C.amber, text: "Noticeable slippage at this size" },
  thin: { col: C.red, text: "Thin liquidity for this size" },
} as const;

const card = {
  background: C.card,
  border: `1px solid ${C.border}`,
  borderRadius: 10,
  padding: "14px 16px",
};

const signedUsd = (n: number) => `${n < 0 ? "-" : ""}${usd(Math.abs(n))}`;

export default function PositionPage({
  markets,
  isMobile,
  isPhone,
}: {
  markets: MarketRow[];
  isMobile: boolean;
  isPhone: boolean;
}) {
  const [mint, setMint] = useState("");
  const [amount, setAmount] = useState("1000");
  const [result, setResult] = useState<PositionCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!mint && markets[0]) setMint(markets[0].mint);
  }, [mint, markets]);

  const amountUsd = Number(amount);
  const valid = mint !== "" && Number.isFinite(amountUsd) && amountUsd > 0;

  const run = async (m = mint, a = amountUsd) => {
    if (!m || !(a > 0)) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await api.position(m, a));
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiRequestError ? e.message : "Position check failed");
    } finally {
      setLoading(false);
    }
  };

  const input = {
    background: C.card2,
    border: `1px solid ${C.border}`,
    borderRadius: 7,
    color: C.text,
    padding: "0 12px",
    height: 38,
    fontSize: 14,
    fontFamily: "inherit",
    width: "100%",
  };

  return (
    <>
      <Card
        title="Check a position size"
        sub="Prices the entry and exit against live DEX liquidity."
        style={{ marginBottom: 16 }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "minmax(0,1fr) minmax(0,1fr) auto",
            gap: 10,
            alignItems: "end",
          }}
        >
          <label style={{ fontSize: 12, color: C.subtle }}>
            Token
            <select
              value={mint}
              onChange={(e) => setMint(e.target.value)}
              style={{ ...input, marginTop: 6 }}
            >
              {markets.map((m) => (
                <option key={m.mint} value={m.mint}>
                  {m.symbol} · {m.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: C.subtle }}>
            Amount (USD)
            <input
              type="number"
              min="1"
              step="any"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              style={{ ...input, marginTop: 6 }}
            />
          </label>
          <button
            type="submit"
            disabled={!valid || loading}
            style={{
              background: valid ? C.accent : C.dimmer,
              color: valid ? "#fff" : C.faint,
              border: "none",
              borderRadius: 7,
              height: 38,
              padding: "0 18px",
              fontSize: 14,
              fontWeight: 500,
              cursor: valid ? "pointer" : "default",
              fontFamily: "inherit",
            }}
          >
            {loading ? "Checking…" : "Check"}
          </button>
        </form>
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setAmount(String(p));
                void run(mint, p);
              }}
              style={{
                background: "none",
                border: `1px solid ${C.border}`,
                borderRadius: 6,
                color: C.subtle,
                padding: "4px 10px",
                fontSize: 13,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              ${p.toLocaleString()}
            </button>
          ))}
        </div>
        {error && <div style={{ color: C.red, fontSize: 13, marginTop: 12 }}>{error}</div>}
      </Card>

      {result && <Result r={result} isMobile={isMobile} isPhone={isPhone} />}
    </>
  );
}

function Result({
  r,
  isMobile,
  isPhone,
}: {
  r: PositionCheck;
  isMobile: boolean;
  isPhone: boolean;
}) {
  const grade = GRADE[r.liquidityGrade];
  const lost = r.amountUsd - r.exit.proceedsUsd;
  return (
    <>
      <div
        style={{
          ...card,
          marginBottom: 16,
          boxShadow: `inset 3px 0 0 ${grade.col}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 13, color: C.subtle, marginBottom: 6 }}>
            {usd(r.amountUsd)} of {r.token.symbol}
          </div>
          <div style={{ fontSize: 18, fontWeight: 600, color: C.text }}>{grade.text}</div>
          <div style={{ fontSize: 14, color: C.muted, marginTop: 6 }}>
            Selling this position right now returns about {usd(r.exit.proceedsUsd)} (
            {signedUsd(-lost)}, {r.exit.costPct.toFixed(2)}% cost).
          </div>
        </div>
        <Pill col={grade.col}>
          {r.liquidityGrade.charAt(0).toUpperCase() + r.liquidityGrade.slice(1)} liquidity
        </Pill>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: isPhone
            ? "minmax(0,1fr)"
            : isMobile
              ? "repeat(2,minmax(0,1fr))"
              : "repeat(4,minmax(0,1fr))",
          gap: 12,
          marginBottom: 16,
        }}
      >
        {[
          {
            l: "If you buy",
            v: `${r.buy.tokensReceived.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
            s: `${r.token.symbol} · worth ${usd(r.buy.valueAtMarkUsd)} (${r.buy.costPct.toFixed(2)}% cost)`,
            c: C.text,
          },
          {
            l: "If you sell",
            v: usd(r.exit.proceedsUsd),
            s: `moves price ${r.exit.priceImpactPct.toFixed(2)}%`,
            c: r.exit.costPct < 1 ? C.green : r.exit.costPct < 5 ? C.amber : C.red,
          },
          {
            l: "In and out",
            v: usd(r.roundTripUsd),
            s: `buy now, sell later at today's price: ${signedUsd(r.roundTripUsd - r.amountUsd)}`,
            c: C.text,
          },
          {
            l: "If top holders sell 30%",
            v: r.stress ? usd(r.stress.positionAfterUsd) : "—",
            s: r.stress
              ? `modeled ${r.stress.impactPct.toFixed(2)}% · run #${r.stress.runId}`
              : "no investigation yet",
            c: r.stress ? C.red : C.faint,
          },
        ].map((m) => (
          <div key={m.l} style={card}>
            <div style={{ fontSize: 12, color: C.subtle, marginBottom: 6 }}>{m.l}</div>
            <div style={{ fontSize: 20, fontWeight: 600, color: m.c, lineHeight: 1.2 }}>{m.v}</div>
            <div style={{ fontSize: 12, color: C.subtle, marginTop: 6, lineHeight: 1.5 }}>
              {m.s}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16 }}>
        <Card
          title="Size guide"
          sub="Largest trade that keeps the average price within each slippage level, before fees."
        >
          {r.sizes.map((s) => (
            <Row
              key={s.slippagePct}
              label={`Within ${s.slippagePct}% slippage`}
              val={`buy ${usd(s.maxBuyUsd)} · sell ${usd(s.maxSellUsd)}`}
            />
          ))}
        </Card>
        <Card title="Market data used">
          <Row label="Price" val={fmtPrice(r.market.priceUsd)} />
          <Row label="DEX liquidity" val={usd(r.market.liquidityUsd)} />
          <Row label="Swap fee assumed" val={`${r.feePct}% per trade`} />
          <Row
            label="Fetched"
            val={`${timeAgo(Date.parse(r.market.fetchedAt))}${r.market.stale ? " · stale" : ""}`}
            valCol={r.market.stale ? C.red : C.text}
          />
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
            {r.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
            <li>Market data from CoinGecko.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
