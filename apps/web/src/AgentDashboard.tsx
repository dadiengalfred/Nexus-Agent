import type { AgentStatus, MarketRow, RunSummary } from "@repo/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PageId } from "./components/layout/nav.ts";
import Sidebar from "./components/layout/Sidebar.tsx";
import Topbar from "./components/layout/Topbar.tsx";
import { C, FONT, PHASES, riskLevel, setRiskBands } from "./components/ui/Shared.tsx";
import { useAlerts } from "./lib/alerts.ts";
import { ApiRequestError, api } from "./lib/api.ts";
import { toUiRuns } from "./lib/runs.ts";
import { useSession } from "./lib/session.ts";
import AgentPage from "./pages/AgentPage.tsx";
import AlertsPage from "./pages/AlertsPage.tsx";
import GapsPage from "./pages/GapsPage.tsx";
import HoldersPage from "./pages/HoldersPage.tsx";
import MarketsPage from "./pages/MarketsPage.tsx";
import OverviewPage, { type RiskFilter } from "./pages/OverviewPage.tsx";
import PositionPage from "./pages/PositionPage.tsx";
import ProfilePage from "./pages/ProfilePage.tsx";
import RunsPage from "./pages/RunsPage.tsx";
import ServicesPage from "./pages/ServicesPage.tsx";

const POLL_INTERVAL = 3000;
const MARKETS_INTERVAL = 30_000;

export default function AgentDashboard() {
  const session = useSession();
  const [page, setPage] = useState<PageId>("dashboard");
  const { alerts, unread, seenId, markSeen } = useAlerts();
  const [rawRuns, setRawRuns] = useState<RunSummary[]>([]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [markets, setMarkets] = useState<MarketRow[]>([]);
  const [cd, setCd] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [slim, setSlim] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 1100);
  const [isTablet, setIsTablet] = useState(window.innerWidth <= 768);
  const [isNarrow, setIsNarrow] = useState(window.innerWidth <= 480);
  // Below this the sidebar becomes a drawer; between this and isMobile it collapses to icons.
  const [isDrawer, setIsDrawer] = useState(window.innerWidth <= 768);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      const drawer = window.innerWidth <= 768;
      setIsMobile(window.innerWidth <= 1100);
      setIsTablet(drawer);
      setIsNarrow(window.innerWidth <= 480);
      setIsDrawer(drawer);
      if (!drawer) setMobileMenuOpen(false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const [runs, statusData] = await Promise.all([api.runs(), api.status()]);
      setRiskBands(statusData.riskBands);
      setRawRuns(runs);
      setStatus(statusData);
      setOffline(false);
    } catch (e) {
      console.warn("Failed to fetch agent data", e);
      setOffline(true);
    } finally {
      setInitialLoading(false);
    }
  }, []);

  const fetchMarkets = useCallback(async () => {
    try {
      setMarkets(await api.markets());
    } catch (e) {
      console.warn("Failed to fetch markets", e);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchData]);

  useEffect(() => {
    fetchMarkets();
    const interval = setInterval(fetchMarkets, MARKETS_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchMarkets]);

  const runs = useMemo(() => toUiRuns(rawRuns), [rawRuns]);
  const running = status?.running ?? false;
  const activePhase = status?.activeRun?.phase ?? null;
  const phase = activePhase ? PHASES.findIndex((p) => p.key === activePhase) : null;

  // Countdown to the next scheduled investigation, from the server's schedule.
  useEffect(() => {
    const next = status?.nextScheduledAt ? Date.parse(status.nextScheduledAt) : null;
    if (running || next === null) {
      setCd(null);
      return;
    }
    const update = () => setCd(Math.max(0, Math.floor((next - Date.now()) / 1000)));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [status?.nextScheduledAt, running]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const handleForceRun = async () => {
    if (running || triggering) return;
    if (session?.user.role === "viewer") {
      setNotice("This account is view-only");
      return;
    }
    setTriggering(true);
    try {
      const started = await api.startRun();
      setNotice(`Investigating ${started.symbol}…`);
      await fetchData();
    } catch (e) {
      setNotice(e instanceof ApiRequestError ? e.message : "Could not start a run");
    } finally {
      setTimeout(() => setTriggering(false), 2000);
    }
  };

  const filtered = runs.filter((r) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      r.insight.toLowerCase().includes(q) ||
      r.symbol.toLowerCase().includes(q) ||
      r.mint.toLowerCase().includes(q) ||
      r.assessmentHash.includes(q) ||
      String(r.id).includes(q);

    let matchRisk = true;
    if (riskFilter === "low") matchRisk = !r.hasError && riskLevel(r.riskScore) === "LOW";
    else if (riskFilter === "medium")
      matchRisk = !r.hasError && riskLevel(r.riskScore) === "MEDIUM";
    else if (riskFilter === "high") matchRisk = !r.hasError && riskLevel(r.riskScore) === "HIGH";
    else if (riskFilter === "failed") matchRisk = r.hasError;

    return matchSearch && matchRisk;
  });

  const busy = running || triggering;

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        overflow: "hidden",
        background: C.bg,
        color: C.text,
        fontFamily: FONT,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0;}
        ::-webkit-scrollbar{width:8px;height:8px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes fadein{from{opacity:0}to{opacity:1}}
        button:not(:disabled):hover{filter:brightness(1.12);}
        tr[tabindex]:hover td{background:${C.card2};}
        tr:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible{outline:2px solid ${C.accent};outline-offset:-2px;}
        a{color:inherit}
      `}</style>

      <Sidebar
        page={page}
        setPage={(p) => {
          setPage(p);
          setMobileMenuOpen(false);
        }}
        slim={slim || (isMobile && !isDrawer)}
        setSlim={setSlim}
        isMobile={isDrawer}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        status={status}
        unreadAlerts={unread}
        lockCompact={isMobile && !isDrawer}
      />

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <Topbar
          page={page}
          search={search}
          setSearch={setSearch}
          running={busy}
          runningLabel={
            status?.activeRun
              ? `Investigating ${status.activeRun.symbol}${phase !== null && phase >= 0 ? ` · ${PHASES[phase]?.label}` : "…"}`
              : null
          }
          runLoop={handleForceRun}
          cd={cd}
          isMobile={isDrawer}
          setMobileMenuOpen={setMobileMenuOpen}
          notice={notice}
          unreadAlerts={unread}
          onOpenAlerts={() => setPage("alerts")}
          onOpenProfile={() => setPage("profile")}
        />

        <div
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            padding: isDrawer ? "16px 12px" : "20px 24px",
          }}
        >
          {offline && (
            <div
              style={{
                background: `${C.red}14`,
                border: `1px solid ${C.red}44`,
                borderRadius: 8,
                padding: "10px 16px",
                marginBottom: 16,
                fontSize: 13,
                color: C.red,
              }}
            >
              API unreachable. Showing the last data received; retrying every few seconds.
            </div>
          )}

          {busy && (
            <div
              style={{
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: 10,
                padding: "12px 16px",
                marginBottom: 16,
                animation: "fadein 0.2s ease",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  fontSize: 13,
                  marginBottom: 10,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ color: C.text, fontWeight: 500 }}>
                  {status?.activeRun
                    ? `Investigation #${status.activeRun.id} · ${status.activeRun.symbol}`
                    : "Starting investigation"}
                </span>
                <span style={{ color: C.subtle }}>
                  {phase !== null && phase >= 0
                    ? `Step ${phase + 1} of ${PHASES.length} · ${PHASES[phase]?.label}`
                    : "Queued"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                {PHASES.map((p, i) => (
                  <div
                    key={p.key}
                    title={p.label}
                    style={{
                      flex: 1,
                      height: 4,
                      borderRadius: 2,
                      background:
                        phase !== null && i < phase ? C.green : i === phase ? C.accent : C.dimmer,
                      transition: "background 0.3s",
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {page === "dashboard" &&
            (initialLoading ? (
              <div style={{ color: C.subtle, fontSize: 14, padding: "40px 0" }}>Loading…</div>
            ) : (
              <OverviewPage
                runs={runs}
                filtered={filtered}
                search={search}
                setPage={setPage}
                status={status}
                markets={markets}
                isMobile={isMobile}
                isTablet={isTablet}
                riskFilter={riskFilter}
                setRiskFilter={setRiskFilter}
                alerts={alerts}
              />
            ))}
          {page === "runs" && (
            <RunsPage
              filtered={filtered}
              search={search}
              isMobile={isMobile}
              isTablet={isTablet}
              isNarrow={isNarrow}
            />
          )}
          {page === "markets" && (
            <MarketsPage markets={markets} status={status} isMobile={isMobile} isPhone={isTablet} />
          )}
          {page === "agent" && <AgentPage runs={filtered} status={status} isMobile={isMobile} />}
          {page === "gaps" && <GapsPage isMobile={isMobile} isPhone={isTablet} />}
          {page === "alerts" && (
            <AlertsPage alerts={alerts} seenId={seenId} markSeen={markSeen} setPage={setPage} />
          )}
          {page === "position" && (
            <PositionPage markets={markets} isMobile={isMobile} isPhone={isTablet} />
          )}
          {page === "services" && <ServicesPage status={status} isMobile={isMobile} />}
          {page === "profile" && <ProfilePage isMobile={isMobile} />}
          {page === "holders" && (
            <HoldersPage runs={filtered} status={status} isMobile={isMobile} isPhone={isTablet} />
          )}
        </div>

        {/* Outside the scroll area so it stays on screen, like the top bar. */}
        <footer
          style={{
            flexShrink: 0,
            padding: isDrawer ? "8px 12px" : "10px 24px",
            borderTop: `1px solid ${C.border2}`,
            background: C.bg,
            fontSize: 12,
            color: C.faint,
            display: "flex",
            gap: isDrawer ? 4 : 16,
            flexWrap: "wrap",
            justifyContent: "space-between",
          }}
        >
          <span>
            Data provided by{" "}
            <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">
              CoinGecko
            </a>{" "}
            · On-chain data provided by{" "}
            <a href="https://www.geckoterminal.com" target="_blank" rel="noopener noreferrer">
              GeckoTerminal
            </a>{" "}
            · holders from Helius · {status?.model ?? "model unknown"}
          </span>
          <span>Observed data, not financial advice.</span>
        </footer>
      </div>
    </div>
  );
}
