import type { UiRun } from "../../lib/runs.ts";
import { C, riskColor } from "./Shared.tsx";

export default function Bars({
  runs,
  highlightedRuns,
  isSearching,
}: {
  runs: UiRun[];
  highlightedRuns: UiRun[];
  isSearching: boolean;
}) {
  const displayRuns = runs.slice(-60);
  const highlighted = new Set(highlightedRuns.map((h) => h.id));
  return (
    <div style={{ position: "relative", height: 64 }}>
      {/* Band edges at 30 and 60 so bar height reads against the risk levels, not the max. */}
      {[30, 60].map((y) => (
        <div
          key={y}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: `${y}%`,
            borderTop: `1px dashed ${C.border}`,
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "flex-end",
          gap: 2,
        }}
      >
        {displayRuns.map((r) => {
          const on = !isSearching || highlighted.has(r.id);
          return (
            <div
              key={r.uid}
              title={`#${r.id} ${r.symbol}: ${r.hasError ? "failed" : r.riskScore}`}
              style={{
                flex: 1,
                maxWidth: 14,
                borderRadius: "2px 2px 0 0",
                height: r.hasError ? "6%" : `${Math.max(4, r.riskScore)}%`,
                background: r.hasError ? C.dim : riskColor(r.riskScore),
                opacity: on ? 0.85 : 0.18,
                transition: "opacity 0.2s",
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
