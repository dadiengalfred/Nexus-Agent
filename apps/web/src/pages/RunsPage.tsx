import { useState } from "react";
import Icon from "../components/ui/Icon.tsx";
import RunModal from "../components/ui/RunModal.tsx";
import {
  Button,
  C,
  Card,
  MONO,
  Pill,
  RiskMeter,
  riskColor,
  statusPill,
  td,
  th,
  timeAgo,
  trunc,
} from "../components/ui/Shared.tsx";
import { exportCsv, type UiRun } from "../lib/runs.ts";

interface RunsPageProps {
  filtered: UiRun[];
  search: string;
  isMobile: boolean;
  isTablet: boolean;
  isNarrow: boolean;
}

const TRIGGER: Record<UiRun["trigger"], string> = {
  scheduled: "Scheduled",
  shock: "Shock",
  manual: "Manual",
};

export default function RunsPage({
  filtered,
  search,
  isMobile,
  isTablet,
  isNarrow,
}: RunsPageProps) {
  const [selectedRun, setSelectedRun] = useState<UiRun | null>(null);

  return (
    <>
      <Card
        title="All investigations"
        sub={`${filtered.length} runs${search ? ` matching "${search}"` : ""}`}
        action={
          <Button onClick={() => exportCsv(filtered, "nexus_investigations.csv")}>
            <Icon name="download" size={15} />
            CSV
          </Button>
        }
        pad={false}
      >
        <div style={{ overflowX: isTablet ? "hidden" : "auto" }}>
          {isTablet ? (
            <RunsCompact runs={filtered} onOpen={setSelectedRun} />
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Run</th>
                  <th style={th}>Token</th>
                  <th style={th}>Finding</th>
                  {!isNarrow && <th style={th}>Risk</th>}
                  {!isTablet && <th style={th}>Trigger</th>}
                  {!isMobile && <th style={{ ...th, textAlign: "right" }}>Top-10 share</th>}
                  {!isMobile && <th style={th}>Hash</th>}
                  <th style={th}>Status</th>
                  <th style={{ ...th, textAlign: "right" }}>When</th>
                </tr>
              </thead>
              <tbody>
                {[...filtered]
                  .reverse()
                  .slice(0, 500)
                  .map((r) => {
                    const st = statusPill(r.status);
                    return (
                      <tr
                        key={r.uid}
                        onClick={() => setSelectedRun(r)}
                        onKeyDown={(e) => e.key === "Enter" && setSelectedRun(r)}
                        tabIndex={0}
                        style={{ cursor: "pointer" }}
                      >
                        <td style={{ ...td, color: C.faint }}>#{r.id}</td>
                        <td style={{ ...td, color: C.text, fontWeight: 600 }}>{r.symbol}</td>
                        <td
                          style={{
                            ...td,
                            maxWidth: isNarrow ? 140 : 360,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          title={r.insight}
                        >
                          {r.insight || "—"}
                        </td>
                        {!isNarrow && (
                          <td style={td}>
                            <RiskMeter score={r.hasError ? null : r.riskScore} />
                          </td>
                        )}
                        {!isTablet && (
                          <td style={{ ...td, color: C.subtle }}>{TRIGGER[r.trigger]}</td>
                        )}
                        {!isMobile && (
                          <td style={{ ...td, textAlign: "right" }}>
                            {r.top10SharePct === null ? "—" : `${r.top10SharePct.toFixed(1)}%`}
                          </td>
                        )}
                        {!isMobile && (
                          <td style={{ ...td, fontFamily: MONO, fontSize: 12, color: C.faint }}>
                            {trunc(r.assessmentHash, 8)}
                          </td>
                        )}
                        <td style={td}>
                          <Pill col={st.col}>{st.label}</Pill>
                        </td>
                        <td style={{ ...td, textAlign: "right", color: C.subtle }}>
                          {timeAgo(r.timestamp)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}
          {filtered.length === 0 && (
            <div style={{ fontSize: 13, color: C.subtle, padding: "20px 16px" }}>
              No investigations match.
            </div>
          )}
        </div>
      </Card>
      <RunModal run={selectedRun} onClose={() => setSelectedRun(null)} isPhone={isTablet} />
    </>
  );
}

/**
 * Phone layout: one cell per run. Token, run number, time and risk share the top line, so the
 * finding below gets the full width of the screen (up to three lines).
 */
function RunsCompact({ runs, onOpen }: { runs: UiRun[]; onOpen: (run: UiRun) => void }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th style={th}>Run · finding</th>
          <th style={{ ...th, width: 88, textAlign: "right" }}>Risk</th>
        </tr>
      </thead>
      <tbody>
        {[...runs]
          .reverse()
          .slice(0, 500)
          .map((r) => {
            const st = statusPill(r.status);
            return (
              <tr
                key={r.uid}
                onClick={() => onOpen(r)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(r)}
                tabIndex={0}
                style={{ cursor: "pointer" }}
              >
                <td colSpan={2} style={{ ...td, whiteSpace: "normal" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ color: C.text, fontWeight: 600 }}>{r.symbol}</span>
                    <span style={{ color: C.faint, fontSize: 12, flex: 1 }}>
                      #{r.id} · {timeAgo(r.timestamp)}
                    </span>
                    {r.status === "published" ? (
                      <span style={{ color: riskColor(r.riskScore), fontWeight: 600 }}>
                        {r.riskScore}
                      </span>
                    ) : (
                      <span style={{ color: st.col, fontSize: 12 }}>{st.label}</span>
                    )}
                  </div>
                  <div
                    style={{
                      display: "-webkit-box",
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      fontSize: 13,
                      lineHeight: 1.45,
                    }}
                  >
                    {r.insight || "—"}
                  </div>
                </td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}
