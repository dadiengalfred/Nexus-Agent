import type { RunDetail } from "@repo/contracts";
import { useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { solscanAccount, solscanToken, type UiRun, usd } from "../../lib/runs.ts";
import Icon from "./Icon.tsx";
import { bareButton, C, MONO, Pill, RiskMeter, Row, statusPill, trunc } from "./Shared.tsx";

const label = {
  fontSize: 13,
  fontWeight: 600,
  color: C.text,
  marginBottom: 6,
} as const;

const TRIGGER = { scheduled: "Scheduled", shock: "Market shock", manual: "Manual" } as const;

export default function RunModal({
  run,
  onClose,
  isPhone = false,
}: {
  run: UiRun | null;
  onClose: () => void;
  isPhone?: boolean;
}) {
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setTraceOpen(false);
    if (!run) return;
    let cancelled = false;
    api
      .run(run.id)
      .then((d) => !cancelled && setDetail(d))
      .catch(
        (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Failed to load"),
      );
    return () => {
      cancelled = true;
    };
  }, [run]);

  useEffect(() => {
    if (!run) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, onClose]);

  if (!run) return null;
  const status = statusPill(run.status);
  const assessment = detail?.assessment ?? null;
  const findings = assessment?.findings ?? null;
  const pad = isPhone ? 16 : 20;
  // The trace is the longest section; on a phone it stays folded so the verdict is reachable.
  const showTrace = !isPhone || traceOpen;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        zIndex: 9999,
        display: "flex",
        justifyContent: "flex-end",
        animation: "fadein 0.15s ease",
      }}
    >
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        style={{ ...bareButton, flex: 1, cursor: "default" }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Investigation ${run.id}`}
        style={{
          background: C.bg,
          borderLeft: `1px solid ${C.border}`,
          width: "100%",
          maxWidth: 560,
          height: "100%",
          paddingBottom: "env(safe-area-inset-bottom)",
          display: "flex",
          flexDirection: "column",
          boxShadow: "-20px 0 40px rgba(0,0,0,0.4)",
        }}
      >
        <div
          style={{
            padding: `0 ${pad}px`,
            height: isPhone ? 52 : 56,
            flexShrink: 0,
            borderBottom: `1px solid ${C.border}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 600, color: C.text }}>
            {run.symbol} <span style={{ color: C.faint, fontWeight: 400 }}>· run #{run.id}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ ...bareButton, color: C.subtle, display: "flex" }}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div style={{ padding: pad, flex: 1, overflowY: "auto", overscrollBehavior: "contain" }}>
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: isPhone ? 14 : 15, color: C.text, lineHeight: 1.6 }}>
              {run.insight || "—"}
            </div>
          </div>

          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}
          >
            <div>
              <div style={{ fontSize: 12, color: C.subtle, marginBottom: 6 }}>Risk score</div>
              <RiskMeter score={run.hasError ? null : run.riskScore} />
            </div>
            <div>
              <div style={{ fontSize: 12, color: C.subtle, marginBottom: 6 }}>Status</div>
              <Pill col={status.col}>{status.label}</Pill>
            </div>
          </div>

          {assessment?.abstainReason && (
            <div
              style={{
                marginBottom: 20,
                padding: "10px 12px",
                borderRadius: 8,
                background: `${C.amber}14`,
                border: `1px solid ${C.amber}40`,
                fontSize: 13,
                color: C.muted,
                lineHeight: 1.6,
              }}
            >
              Abstained: {assessment.abstainReason}
            </div>
          )}

          <div style={{ marginBottom: 10 }}>
            <div style={label}>Run</div>
            {[
              { l: "Finished", v: new Date(run.timestamp).toLocaleString() },
              { l: "Duration", v: `${(run.durationMs / 1000).toFixed(1)} s` },
              { l: "Trigger", v: TRIGGER[run.trigger] },
              { l: "Model", v: run.model ?? "none (no narrative)" },
              {
                l: "Data coverage",
                v: assessment ? `${Math.round(assessment.coverage * 100)}%` : "—",
              },
            ].map(({ l, v }) => (
              <Row key={l} label={l} val={v} />
            ))}
          </div>

          {assessment && (
            <div style={{ marginTop: 20 }}>
              <div style={label}>Risk model (deterministic)</div>
              {assessment.components.map((c) => (
                <Row
                  key={c.key}
                  label={c.label}
                  val={
                    c.value === null
                      ? "no data"
                      : `${c.value} · ${c.points.toFixed(1)}/${c.maxPoints}`
                  }
                  valCol={c.value === null ? C.faint : C.text}
                />
              ))}
            </div>
          )}

          {assessment && assessment.scenarios.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <div style={label}>Stress scenarios (modeled, not observed)</div>
              {assessment.scenarios.map((set) => (
                <div key={set.evidenceId} style={{ marginBottom: 12 }}>
                  {set.results.map((r) => (
                    <Row
                      key={`${set.evidenceId}-${r.alpha}`}
                      label={`${r.label}${r.alpha > 0 ? ` (${usd(r.soldUsd)})` : ""}`}
                      val={`${r.priceImpactPct.toFixed(2)}%`}
                      valCol={
                        r.priceImpactPct <= -20 ? C.red : r.priceImpactPct < 0 ? C.amber : C.text
                      }
                    />
                  ))}
                  <div style={{ fontSize: 12, color: C.subtle, marginTop: 8, lineHeight: 1.7 }}>
                    About {usd(set.absorbable10PctUsd)} of selling moves price 10% · evidence{" "}
                    <span style={{ fontFamily: MONO }}>{set.evidenceId}</span>
                  </div>
                </div>
              ))}
              <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.7 }}>
                {assessment.scenarios[0]?.assumptions.map((a) => (
                  <div key={a}>· {a}</div>
                ))}
              </div>
            </div>
          )}

          {findings && (
            <div style={{ marginTop: 20 }}>
              <div style={label}>Findings</div>
              {[
                { title: "Observed", items: findings.observations, col: C.green },
                { title: "Hypothesis", items: findings.hypotheses, col: C.amber },
                { title: "Counter", items: findings.counterevidence, col: C.blue },
              ].flatMap(({ title, items, col }) =>
                items.map((item) => (
                  <div
                    key={`${title}-${item.text}`}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 10px",
                      padding: "9px 0",
                      borderBottom: `1px solid ${C.border2}`,
                    }}
                  >
                    <div style={{ flexShrink: 0, width: 82 }}>
                      <Pill col={col}>{title}</Pill>
                    </div>
                    {/* Drops under the label when the panel is too narrow for both side by side. */}
                    <div
                      style={{
                        flex: "1 1 220px",
                        minWidth: 0,
                        fontSize: 13,
                        color: C.muted,
                        lineHeight: 1.6,
                      }}
                    >
                      {item.text}{" "}
                      <span style={{ color: C.faint, fontFamily: MONO, fontSize: 11 }}>
                        [{item.evidenceIds.join(", ")}]
                      </span>
                    </div>
                  </div>
                )),
              )}
              {findings.limitations.length > 0 && (
                <div style={{ fontSize: 12, color: C.subtle, lineHeight: 1.7, marginTop: 10 }}>
                  {findings.limitations.map((l) => (
                    <div key={l}>· {l}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {detail && (
            <div style={{ marginTop: 20 }}>
              {isPhone ? (
                <button
                  type="button"
                  onClick={() => setTraceOpen((o) => !o)}
                  aria-expanded={traceOpen}
                  style={{
                    ...bareButton,
                    ...label,
                    width: "100%",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "4px 0",
                  }}
                >
                  <span>
                    Tool trace{" "}
                    <span style={{ color: C.faint, fontWeight: 400 }}>
                      · {detail.toolTrace.length} calls
                    </span>
                  </span>
                  <span style={{ color: C.subtle, fontWeight: 400, fontSize: 12 }}>
                    {traceOpen ? "Hide" : "Show"}
                  </span>
                </button>
              ) : (
                <div style={label}>Tool trace</div>
              )}
              {showTrace &&
                detail.toolTrace.map((t, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: the trace is append-only and never reordered
                    key={`${t.at}-${t.tool}-${i}`}
                    style={{
                      padding: "8px 0",
                      borderBottom: `1px solid ${C.border2}`,
                      fontSize: 13,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        gap: "2px 10px",
                      }}
                    >
                      <span
                        style={{ color: t.ok ? C.text : C.red, fontFamily: MONO, fontSize: 12 }}
                      >
                        {t.ok ? "" : "failed · "}
                        {t.tool}
                        {t.byAgent && <span style={{ color: C.subtle }}> · agent</span>}
                      </span>
                      <span style={{ color: C.subtle, flexShrink: 0 }}>
                        {t.evidenceId ? `${t.evidenceId} · ` : ""}
                        {t.durationMs}ms
                      </span>
                    </div>
                    <div style={{ color: C.subtle, fontSize: 12, marginTop: 3, lineHeight: 1.5 }}>
                      {t.detail}
                    </div>
                  </div>
                ))}
            </div>
          )}
          {!detail && !error && (
            <div style={{ fontSize: 12, color: C.subtle, marginTop: 20 }}>
              Loading evidence trail…
            </div>
          )}
          {error && <div style={{ fontSize: 12, color: C.red, marginTop: 20 }}>{error}</div>}

          <div style={{ marginTop: 20 }}>
            <div style={label}>On-chain identifiers</div>
            {[
              { l: "Token mint", v: run.mint, href: solscanToken(run.mint), c: C.muted },
              {
                l: `Top pool${run.topPoolName ? ` · ${run.topPoolName}` : ""}`,
                v: run.topPool ?? "—",
                href: run.topPool ? solscanAccount(run.topPool) : null,
                c: C.muted,
              },
              {
                l: "Largest token account",
                v: run.largestAccount ?? "—",
                href: run.largestAccount ? solscanAccount(run.largestAccount) : null,
                c: C.muted,
              },
              {
                l: "Assessment hash (SHA-256)",
                v: run.assessmentHash || "—",
                href: null,
                c: C.faint,
              },
            ].map(({ l, v, href, c }) => (
              <div key={l} style={{ padding: "10px 0", borderBottom: `1px solid ${C.border2}` }}>
                <div style={{ fontSize: 12, color: C.subtle, marginBottom: 4 }}>{l}</div>
                <div
                  style={{
                    fontSize: 12,
                    color: c,
                    fontFamily: MONO,
                    wordBreak: "break-all",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  {/* Phones show a shortened address; the full one is in the title and on Solscan. */}
                  <span title={v}>{isPhone && v !== "—" ? trunc(v, 10) : v}</span>
                  {href && (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: C.subtle,
                        textDecoration: "none",
                        fontSize: 12,
                        fontFamily: "inherit",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        flexShrink: 0,
                      }}
                    >
                      Solscan <Icon name="external" size={12} />
                    </a>
                  )}
                </div>
              </div>
            ))}
            {run.priceUsd !== null && (
              <div style={{ fontSize: 12, color: C.subtle, marginTop: 10 }}>
                Price {usd(run.priceUsd)} · DEX liquidity {usd(run.liquidityUsd)} · Data provided by
                CoinGecko and Helius
              </div>
            )}
          </div>

          {assessment && (
            <div style={{ fontSize: 12, color: C.faint, marginTop: 14, lineHeight: 1.6 }}>
              {assessment.disclaimer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
