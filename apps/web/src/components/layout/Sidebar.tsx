import type { AgentStatus } from "@repo/contracts";
import Icon from "../ui/Icon.tsx";
import { bareButton, C } from "../ui/Shared.tsx";
import { NAV_GROUPS, type PageId } from "./nav.ts";

interface SidebarProps {
  page: PageId;
  setPage: (page: PageId) => void;
  slim: boolean;
  setSlim: (slim: boolean) => void;
  isMobile: boolean;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  status: AgentStatus | null;
  unreadAlerts: number;
  /** Collapsed by the window width; the manual toggle would do nothing, so it is hidden. */
  lockCompact: boolean;
}

export default function Sidebar({
  page,
  setPage,
  slim,
  setSlim,
  isMobile,
  mobileMenuOpen,
  setMobileMenuOpen,
  status,
  unreadAlerts,
  lockCompact,
}: SidebarProps) {
  const compact = slim && !isMobile;
  return (
    <>
      {isMobile && mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileMenuOpen(false)}
          style={{
            ...bareButton,
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.55)",
            zIndex: 99,
          }}
        />
      )}
      <aside
        style={{
          width: compact ? 60 : 220,
          transition: "width .2s ease, transform .2s ease",
          flexShrink: 0,
          background: C.side,
          borderRight: `1px solid ${C.border}`,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          position: isMobile ? "fixed" : "relative",
          top: 0,
          bottom: 0,
          left: 0,
          zIndex: 100,
          transform: isMobile && !mobileMenuOpen ? "translateX(-100%)" : "none",
        }}
      >
        <div
          style={{
            height: 56,
            padding: compact ? "0" : "0 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: compact ? "center" : "space-between",
            borderBottom: `1px solid ${C.border}`,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: 7,
                background: C.accent,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
                fontWeight: 700,
                color: "#fff",
              }}
            >
              N
            </div>
            {!compact && (
              <span style={{ fontSize: 15, fontWeight: 600, color: C.text }}>Nexus</span>
            )}
          </div>
          {isMobile && (
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileMenuOpen(false)}
              style={{ ...bareButton, color: C.subtle, display: "flex" }}
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </div>

        <nav style={{ flex: 1, padding: "10px 8px", overflowY: "auto" }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBottom: 14 }}>
              {!compact && (
                <div
                  style={{
                    fontSize: 12,
                    color: C.faint,
                    padding: "4px 10px 6px",
                    fontWeight: 500,
                  }}
                >
                  {group.title}
                </div>
              )}
              {group.items.map((n) => {
                const active = page === n.id;
                const badge = n.id === "alerts" && unreadAlerts > 0 ? unreadAlerts : 0;
                return (
                  <button
                    type="button"
                    key={n.id}
                    onClick={() => setPage(n.id)}
                    aria-current={active ? "page" : undefined}
                    title={compact ? n.label : undefined}
                    style={{
                      ...bareButton,
                      position: "relative",
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      height: 34,
                      padding: compact ? 0 : "0 10px",
                      justifyContent: compact ? "center" : "flex-start",
                      borderRadius: 7,
                      background: active ? C.card2 : "transparent",
                      color: active ? C.text : C.subtle,
                      marginBottom: 2,
                    }}
                  >
                    <Icon
                      name={n.icon}
                      size={17}
                      style={{ color: active ? C.accent : "currentColor" }}
                    />
                    {!compact && (
                      <span style={{ fontSize: 14, fontWeight: active ? 500 : 400, flex: 1 }}>
                        {n.label}
                      </span>
                    )}
                    {badge > 0 && (
                      <span
                        style={
                          compact
                            ? {
                                position: "absolute",
                                top: 6,
                                right: 12,
                                width: 7,
                                height: 7,
                                borderRadius: "50%",
                                background: C.accent,
                              }
                            : {
                                fontSize: 12,
                                fontWeight: 600,
                                color: "#fff",
                                background: C.accent,
                                borderRadius: 9,
                                padding: "0 6px",
                                lineHeight: "18px",
                              }
                        }
                      >
                        {compact ? null : badge > 9 ? "9+" : badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div
          style={{
            borderTop: `1px solid ${C.border}`,
            padding: compact ? "12px 0" : "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: compact ? "center" : "space-between",
            gap: 8,
          }}
        >
          {!compact && (
            <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.5 }}>
              <span style={{ color: status ? C.green : C.faint }}>●</span> Solana{" "}
              {status?.cluster ?? "—"}
              <br />
              {status
                ? `CoinGecko ${status.coingeckoPlan === "pro" ? "Pro" : "Demo"} · Helius`
                : "Connecting…"}
            </div>
          )}
          {!isMobile && !lockCompact && (
            <button
              type="button"
              onClick={() => setSlim(!slim)}
              aria-label={slim ? "Expand sidebar" : "Collapse sidebar"}
              title={slim ? "Expand sidebar" : "Collapse sidebar"}
              style={{ ...bareButton, color: C.faint, display: "flex", padding: 4 }}
            >
              <Icon name={slim ? "expand" : "collapse"} size={16} />
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
