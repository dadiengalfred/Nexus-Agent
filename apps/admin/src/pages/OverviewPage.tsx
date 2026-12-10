import type { AdminOverview, AdminProduct } from "@repo/contracts";
import { RefreshCw } from "lucide-react";
import { href } from "../lib/route.ts";
import { button, bytes, C, Card, Notice, PageHeader, timeAgo } from "../lib/ui.tsx";
import type { Loaded } from "../lib/useLoad.ts";

const PRODUCTS: { id: AdminProduct; label: string; blurb: string }[] = [
  { id: "nexus", label: "Nexus", blurb: "Risk agent: runs, alerts, market data" },
  { id: "keel", label: "Keel", blurb: "Portfolio exposure analyses and paper trading" },
  { id: "stratum", label: "Stratum", blurb: "Contagion snapshots, early warnings, reports" },
];

export default function OverviewPage({ overview }: { overview: Loaded<AdminOverview> }) {
  const { data, error, loading, reload } = overview;
  const totalRows = data?.tables.reduce((sum, table) => sum + table.rows, 0) ?? 0;

  return (
    <div style={{ maxWidth: 1100 }}>
      <PageHeader
        title="Overview"
        subtitle={
          data ? `Live from the database · checked ${timeAgo(data.generatedAt)}` : "Loading…"
        }
        actions={
          <button type="button" onClick={reload} disabled={loading} style={button}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {data && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
              marginBottom: 24,
            }}
          >
            <Stat label="Users" value={data.users.toLocaleString()} link="#/users" />
            <Stat label="Database size" value={bytes(data.databaseBytes)} />
            <Stat label="Rows across tables" value={totalRows.toLocaleString()} />
            <Stat label="Tables" value={String(data.tables.length)} />
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 16,
            }}
          >
            {PRODUCTS.map((product) => (
              <Card key={product.id} style={{ padding: 18 }}>
                <div style={{ fontWeight: 600 }}>{product.label}</div>
                <div style={{ color: C.faint, fontSize: 12, margin: "2px 0 12px" }}>
                  {product.blurb}
                </div>
                {data.tables
                  .filter((table) => table.product === product.id)
                  .map((table) => (
                    <a
                      key={table.name}
                      href={href({ page: "table", table: table.name })}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr auto auto",
                        gap: 12,
                        alignItems: "baseline",
                        padding: "8px 0",
                        borderTop: `1px solid ${C.border2}`,
                        textDecoration: "none",
                        color: C.muted,
                        fontSize: 13,
                      }}
                    >
                      <span>{table.label}</span>
                      <span style={{ fontVariantNumeric: "tabular-nums", color: C.text }}>
                        {table.rows.toLocaleString()}
                      </span>
                      <span
                        style={{ color: C.faint, fontSize: 12, minWidth: 64, textAlign: "right" }}
                      >
                        {timeAgo(table.latestAt)}
                      </span>
                    </a>
                  ))}
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, link }: { label: string; value: string; link?: string }) {
  const body = (
    <Card style={{ padding: "16px 18px" }}>
      <div style={{ color: C.subtle, fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: C.text }}>{value}</div>
    </Card>
  );
  return link ? (
    <a href={link} style={{ textDecoration: "none", color: "inherit" }}>
      {body}
    </a>
  ) : (
    body
  );
}
