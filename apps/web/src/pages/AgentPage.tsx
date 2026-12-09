import type { AgentStatus, AgentTool, SettingsRecord } from "@repo/contracts";
import { useEffect, useState } from "react";
import {
  C,
  Card,
  MONO,
  Pill,
  Row,
  riskLevelColor,
  riskLevelLabel,
  timeAgo,
  trunc,
} from "../components/ui/Shared.tsx";
import { api } from "../lib/api.ts";
import type { UiRun } from "../lib/runs.ts";

const SOURCE_LABEL: Record<AgentTool["source"], string> = {
  coingecko: "CoinGecko",
  helius: "Helius",
  nexus: "Nexus",
};

export default function AgentPage({
  runs,
  status,
  isMobile,
}: {
  runs: UiRun[];
  status: AgentStatus | null;
  isMobile: boolean;
}) {
  const settings = useSettings(status?.settingsVersion ?? null);
  const latest = runs[runs.length - 1];
  const published = runs.filter((r) => r.status === "published").length;
  const abstained = runs.filter((r) => r.abstained).length;
  const failed = runs.filter((r) => r.hasError).length;
  const avgMs = Math.round(runs.reduce((a, r) => a + r.durationMs, 0) / (runs.length || 1));

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "repeat(2, minmax(0,1fr))",
        gap: 16,
        alignItems: "start",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card title="Configuration">
          <Row label="State" val={status?.running ? "Investigating" : "Idle"} />
          <Row label="Model" val={status?.model ?? "—"} />
          <Row label="Provider" val={status?.llmProvider ?? "—"} />
          <Row
            label="Fallback"
            val={
              status
                ? status.fallbackModel
                  ? `${status.fallbackModel} · ${status.fallbackProvider ?? ""}`
                  : "None"
                : "—"
            }
          />
          <Row label="Prompt version" val={status?.promptVersion ?? "—"} />
          <Row
            label="Schedule"
            val={
              status ? `Every ${Math.round(status.intervalMs / 60_000)} min, and on shocks` : "—"
            }
          />
        </Card>
        <Card title="Record" sub="Each assessment is hashed (SHA-256 over canonical JSON).">
          <Row label="Published" val={published} />
          <Row label="Abstained" val={abstained} />
          <Row label="Failed" val={failed} valCol={failed ? C.red : C.text} />
          <Row label="Average duration" val={`${(avgMs / 1000).toFixed(1)}s`} />
          <Row
            label="Last run"
            val={latest ? `${latest.symbol} · ${timeAgo(latest.timestamp)}` : "—"}
          />
          <Row label="Last hash" val={trunc(latest?.assessmentHash, 12)} mono />
        </Card>
      </div>
      <RiskModelCard record={settings} />
      <Card title="Tools" sub="Read-only. No signing, no keys, no arbitrary URLs or SQL.">
        {!status && <div style={{ fontSize: 13, color: C.subtle }}>Loading…</div>}
        {status?.tools.map((t) => (
          <div key={t.name} style={{ padding: "10px 0", borderBottom: `1px solid ${C.border2}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span style={{ fontFamily: MONO, fontSize: 12, color: C.text }}>{t.name}</span>
              <Pill col={C.subtle}>{SOURCE_LABEL[t.source]}</Pill>
            </div>
            <div style={{ fontSize: 13, color: C.subtle, lineHeight: 1.5 }}>{t.description}</div>
          </div>
        ))}
        <p style={{ fontSize: 12, color: C.faint, lineHeight: 1.6, marginTop: 10 }}>
          Token names and metadata from chain are treated as untrusted text.
        </p>
      </Card>
    </div>
  );
}

/** Fetched once, then again only when the status reports a new settings version. */
function useSettings(version: number | null): SettingsRecord | null {
  const [record, setRecord] = useState<SettingsRecord | null>(null);
  useEffect(() => {
    if (version === null) return;
    let cancelled = false;
    api
      .settings()
      .then((r) => !cancelled && setRecord(r))
      .catch((e: unknown) => console.warn("Failed to load settings", e));
    return () => {
      cancelled = true;
    };
  }, [version]);
  return record;
}

type ComponentKey = keyof SettingsRecord["settings"]["risk"]["weights"];

const COMPONENTS: { key: ComponentKey; label: string; fmt: (v: number) => string }[] = [
  { key: "concentration", label: "Top-10 account share", fmt: (v) => `${v}%` },
  { key: "liquidity", label: "DEX liquidity / market cap", fmt: (v) => `${v}%` },
  { key: "volatility", label: "24h price move", fmt: (v) => `${v}%` },
  { key: "sellPressure", label: "Sell share of trades", fmt: (v) => `${v}%` },
  { key: "turnover", label: "Volume / liquidity", fmt: (v) => `${v}x` },
];

function RiskModelCard({ record }: { record: SettingsRecord | null }) {
  if (!record) {
    return (
      <Card title="Risk model">
        <div style={{ fontSize: 13, color: C.subtle }}>Loading…</div>
      </Card>
    );
  }
  const { settings } = record;
  const { risk } = settings;
  return (
    <Card
      title="Risk model"
      sub={`Settings v${record.version} · updated ${timeAgo(Date.parse(record.updatedAt))}. Served by /v1/settings.`}
    >
      {COMPONENTS.map((c) => {
        const range = risk.ranges[c.key];
        return (
          <Row
            key={c.key}
            label={c.label}
            val={`${risk.weights[c.key]} pts · ${c.fmt(range.from)} → ${c.fmt(range.to)}`}
          />
        );
      })}
      {record.riskBands.map((b) => (
        <Row
          key={b.level}
          label={`${riskLevelLabel(b.level)} risk`}
          val={`${b.min}–${b.max}`}
          valCol={riskLevelColor(b.level)}
        />
      ))}
      <Row label="Abstains below coverage" val={`${Math.round(risk.minCoverage * 100)}%`} />
      <Row label="Rallies weigh" val={`${risk.riseWeight}× a fall`} />
      <Row label="Sell share needs" val={`${risk.minTradesForSellPressure}+ trades`} />
      <Row
        label="Stress scenarios"
        val={settings.scenarios.alphas.map((a) => `${Math.round(a * 100)}%`).join(", ")}
      />
      <Row label="Risk alert" val={`+${settings.alerts.riskJumpPoints} pts, or entering High`} />
      <p style={{ fontSize: 12, color: C.faint, lineHeight: 1.6, marginTop: 10 }}>
        Each range scores 0 points at its first value and full points at its second. Weights are
        documented defaults, not fitted to history.
      </p>
    </Card>
  );
}
