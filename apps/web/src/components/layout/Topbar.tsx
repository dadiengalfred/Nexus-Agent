import Icon from "../ui/Icon.tsx";
import { Button, bareButton, C } from "../ui/Shared.tsx";
import AccountMenu from "./AccountMenu.tsx";
import { type PageId, pageLabel } from "./nav.ts";

interface TopbarProps {
  page: PageId;
  search: string;
  setSearch: (value: string) => void;
  running: boolean;
  runningLabel: string | null;
  runLoop: () => void;
  cd: number | null;
  isMobile: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  notice: string | null;
  unreadAlerts: number;
  onOpenAlerts: () => void;
  onOpenProfile: () => void;
}

const fmtCd = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function Topbar({
  page,
  search,
  setSearch,
  running,
  runningLabel,
  runLoop,
  cd,
  isMobile,
  setMobileMenuOpen,
  notice,
  unreadAlerts,
  onOpenAlerts,
  onOpenProfile,
}: TopbarProps) {
  const searchable = page === "dashboard" || page === "runs";
  return (
    <header
      style={{
        height: 56,
        padding: isMobile ? "0 12px" : "0 24px",
        borderBottom: `1px solid ${C.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        {isMobile && (
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileMenuOpen(true)}
            style={{ ...bareButton, color: C.muted, display: "flex" }}
          >
            <Icon name="menu" size={20} />
          </button>
        )}
        <h1 style={{ fontSize: 16, fontWeight: 600, color: C.text, whiteSpace: "nowrap" }}>
          {pageLabel(page)}
        </h1>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        {notice && !isMobile && (
          <span style={{ fontSize: 13, color: C.subtle, maxWidth: 260 }}>{notice}</span>
        )}

        {searchable && !isMobile && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: 7,
              padding: "0 10px",
              height: 32,
              width: 240,
              color: C.faint,
            }}
          >
            <Icon name="search" size={15} />
            <input
              aria-label="Search investigations"
              style={{
                background: "none",
                border: "none",
                outline: "none",
                color: C.text,
                fontSize: 13,
                fontFamily: "inherit",
                flex: 1,
                minWidth: 0,
              }}
              placeholder="Search investigations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                style={{ ...bareButton, display: "flex", color: C.faint }}
                onClick={() => setSearch("")}
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </label>
        )}

        {!isMobile && (
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontSize: 13,
              color: C.subtle,
              whiteSpace: "nowrap",
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: running ? C.accent : C.green,
                animation: running ? "blink 1.2s infinite" : "none",
              }}
            />
            {running
              ? (runningLabel ?? "Investigating…")
              : cd !== null
                ? `Next run in ${fmtCd(cd)}`
                : "Idle"}
          </span>
        )}

        <button
          type="button"
          onClick={onOpenAlerts}
          aria-label={unreadAlerts > 0 ? `${unreadAlerts} new alerts` : "Alerts"}
          title={unreadAlerts > 0 ? `${unreadAlerts} new alerts` : "Alerts"}
          style={{
            ...bareButton,
            position: "relative",
            width: 32,
            height: 32,
            borderRadius: 7,
            border: `1px solid ${C.border}`,
            background: C.card,
            color: unreadAlerts > 0 ? C.text : C.subtle,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <Icon name="alerts" size={16} />
          {unreadAlerts > 0 && (
            <span
              style={{
                position: "absolute",
                top: 6,
                right: 7,
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: C.accent,
                boxShadow: `0 0 0 2px ${C.card}`,
              }}
            />
          )}
        </button>

        <Button primary onClick={runLoop} disabled={running}>
          <Icon name="play" size={13} />
          {isMobile ? "Run" : running ? "Running…" : "Run investigation"}
        </Button>
        <AccountMenu onOpenProfile={onOpenProfile} />
      </div>
    </header>
  );
}
