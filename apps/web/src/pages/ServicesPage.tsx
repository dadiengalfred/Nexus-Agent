import type { AgentStatus, ServiceStats } from "@repo/contracts";
import { C, Card, Pill, Row } from "../components/ui/Shared.tsx";

export default function ServicesPage({
  status,
  isMobile,
}: {
  status: AgentStatus | null;
  isMobile: boolean;
}) {
  const services: {
    name: string;
    plan: string;
    desc: string;
    stats: ServiceStats | undefined;
  }[] = [
    {
      name: "CoinGecko",
      plan: status ? `${status.coingeckoPlan === "pro" ? "Pro" : "Demo"} API` : "—",
      desc: "Every price, liquidity, volume and pool figure.",
      stats: status?.services.coingecko,
    },
    {
      name: "Helius",
      plan: status ? `RPC · ${status.cluster}` : "—",
      desc: "Token supply and largest accounts, read from Solana.",
      stats: status?.services.helius,
    },
    {
      name: "LLM",
      plan: status ? `${status.llmProvider} · ${status.model}` : "—",
      desc: status?.fallbackModel
        ? `Plans inspections and writes findings. It never sets the risk score. Falls back to ${status.fallbackModel} if the primary fails.`
        : "Plans inspections and writes findings. It never sets the risk score.",
      stats: status?.services.llm,
    },
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "repeat(3, minmax(0,1fr))",
        gap: 16,
        alignItems: "start",
      }}
    >
      {services.map((s) => {
        const failureRate = s.stats && s.stats.calls > 0 ? s.stats.failures / s.stats.calls : 0;
        const healthy = failureRate < 0.2;
        return (
          <Card
            key={s.name}
            title={s.name}
            sub={s.desc}
            action={
              s.stats?.calls ? (
                <Pill col={healthy ? C.green : C.red}>{healthy ? "Operational" : "Degraded"}</Pill>
              ) : (
                <Pill col={C.subtle}>No calls yet</Pill>
              )
            }
          >
            <Row
              label="Tools used"
              val={s.stats?.tools.length ? s.stats.tools.join(", ") : "—"}
              mono
            />
            <Row label="Plan / model" val={s.plan} />
            <Row label="Calls, last 50 runs" val={s.stats?.calls ?? 0} />
            <Row
              label="Failures"
              val={s.stats?.failures ?? 0}
              valCol={s.stats?.failures ? C.red : C.text}
            />
            <Row
              label="Average latency"
              val={
                s.stats?.avgLatencyMs != null ? `${s.stats.avgLatencyMs.toLocaleString()} ms` : "—"
              }
            />
          </Card>
        );
      })}
    </div>
  );
}
