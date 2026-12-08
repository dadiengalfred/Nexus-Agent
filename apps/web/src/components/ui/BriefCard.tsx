import { type Alert, BriefData } from "@repo/contracts";
import type { ReactNode } from "react";
import { C, Card, changeColor, LinkButton, riskColor, timeAgo } from "./Shared.tsx";

const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;

/** The brief's facts as a small structured block; falls back to the stored text for odd shapes. */
export function BriefBody({ brief, compact = false }: { brief: Alert; compact?: boolean }) {
  // Validated like any API data; an older or unexpected shape falls back to the plain text.
  const parsed = BriefData.safeParse(brief.data);
  if (!parsed.success) {
    return (
      <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.65, whiteSpace: "pre-wrap" }}>
        {brief.body}
      </div>
    );
  }
  const { facts, intro } = parsed.data;
  const inv = facts.investigations;
  const movers = compact ? facts.movers.slice(0, 3) : facts.movers;

  const stat = (label: string, value: ReactNode, sub?: ReactNode) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12, color: C.faint, marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: C.text, whiteSpace: "nowrap" }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: C.subtle, marginTop: 2 }}>{sub}</div>}
    </div>
  );

  return (
    <div>
      {intro && (
        <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.65, marginBottom: 14 }}>{intro}</p>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
          gap: 14,
          marginBottom: movers.length > 0 ? 14 : 0,
        }}
      >
        {stat(
          "Investigations",
          inv.total,
          `${inv.published} published${inv.failed ? ` · ${inv.failed} failed` : ""}`,
        )}
        {stat(
          "Highest risk",
          facts.highestRisk ? (
            <>
              {facts.highestRisk.symbol}{" "}
              <span style={{ color: riskColor(facts.highestRisk.score) }}>
                {facts.highestRisk.score}
              </span>
            </>
          ) : (
            "—"
          ),
          facts.highestRisk ? `Run #${facts.highestRisk.runId}` : "No scored runs",
        )}
        {stat(
          "Widest gap",
          facts.widestGap ? `${facts.widestGap.symbol} ${facts.widestGap.grossGapPct}%` : "—",
          `${facts.tokensWithOpenGap} tokens above fees`,
        )}
        {stat(
          "Alerts",
          facts.alerts.gap + facts.alerts.shock + facts.alerts.risk,
          `${facts.alerts.gap} gap · ${facts.alerts.shock} shock · ${facts.alerts.risk} risk`,
        )}
      </div>
      {movers.length > 0 && (
        <div style={{ borderTop: `1px solid ${C.border2}`, paddingTop: 10 }}>
          <div style={{ fontSize: 12, color: C.faint, marginBottom: 6 }}>Biggest moves, 24h</div>
          {movers.map((m) => (
            <div
              key={m.symbol}
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 80px 120px",
                fontSize: 13,
                padding: "4px 0",
              }}
            >
              <span style={{ color: C.text }}>{m.symbol}</span>
              <span style={{ color: changeColor(m.priceChangePct), textAlign: "right" }}>
                {signed(m.priceChangePct)}
              </span>
              <span style={{ color: C.subtle, textAlign: "right" }}>
                {m.liquidityChangePct === null ? "" : `liq ${signed(m.liquidityChangePct)}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Latest morning brief on the Overview. */
export default function BriefCard({ brief, onOpen }: { brief: Alert | null; onOpen: () => void }) {
  if (!brief) {
    return (
      <Card title="Morning brief">
        <div style={{ fontSize: 13, color: C.subtle }}>Published daily at 07:00 WAT.</div>
      </Card>
    );
  }
  return (
    <Card
      title={brief.title}
      sub={timeAgo(Date.parse(brief.createdAt))}
      action={<LinkButton onClick={onOpen}>All alerts</LinkButton>}
    >
      <BriefBody brief={brief} compact />
    </Card>
  );
}
