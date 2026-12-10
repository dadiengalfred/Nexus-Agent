import type { CSSProperties, ReactNode } from "react";

/** Same palette as the Nexus dashboard so the two feel like one product family. */
export const C = {
  bg: "#0c0d0f",
  side: "#0f1013",
  card: "#131418",
  card2: "#181a1f",
  border: "#24262c",
  border2: "#1c1e23",
  accent: "#f97316",
  accentSoft: "rgba(249,115,22,0.12)",
  green: "#3fb950",
  red: "#f0524f",
  blue: "#58a6ff",
  text: "#ececee",
  muted: "#c2c4ca",
  subtle: "#959aa3",
  faint: "#6f747d",
};

export const mono: CSSProperties = {
  fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
};

export const button: CSSProperties = {
  background: C.card2,
  border: `1px solid ${C.border}`,
  borderRadius: 6,
  padding: "6px 12px",
  cursor: "pointer",
  color: C.muted,
  fontSize: 13,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 16,
        marginBottom: 20,
        flexWrap: "wrap",
      }}
    >
      <div>
        <h1 style={{ fontSize: 20, fontWeight: 600, color: C.text }}>{title}</h1>
        {subtitle && <div style={{ color: C.subtle, marginTop: 4, fontSize: 13 }}>{subtitle}</div>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8 }}>{actions}</div>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  const color = tone === "error" ? C.red : C.subtle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      style={{
        border: `1px solid ${tone === "error" ? "rgba(240,82,79,0.35)" : C.border}`,
        background: tone === "error" ? "rgba(240,82,79,0.08)" : C.card,
        color,
        borderRadius: 8,
        padding: "10px 14px",
        fontSize: 13,
      }}
    >
      {children}
    </div>
  );
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

export function dateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
