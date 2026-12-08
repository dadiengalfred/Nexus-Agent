import type { Alert, AlertKind } from "@repo/contracts";
import { useEffect, useState } from "react";
import type { PageId } from "../components/layout/nav.ts";
import { BriefBody } from "../components/ui/BriefCard.tsx";
import { bareButton, C, Card, LinkButton, Pill, timeAgo } from "../components/ui/Shared.tsx";

const KIND_LABEL: Record<AlertKind, string> = {
  gap: "Price gap",
  shock: "Market shock",
  risk: "Risk change",
  brief: "Morning brief",
};

const KIND_PAGE: Partial<Record<AlertKind, PageId>> = {
  gap: "gaps",
  shock: "markets",
  risk: "runs",
};

export const severityColor = (a: Alert) =>
  a.severity === "warning" ? C.red : a.severity === "notice" ? C.amber : C.subtle;

export default function AlertsPage({
  alerts,
  seenId,
  markSeen,
  setPage,
}: {
  alerts: Alert[];
  seenId: number;
  markSeen: () => void;
  setPage: (page: PageId) => void;
}) {
  const [filter, setFilter] = useState<AlertKind | "all">("all");
  // Snapshot of what was unread when the page opened, so highlights survive marking as seen.
  const [unreadFrom] = useState(seenId);

  useEffect(() => {
    markSeen();
  }, [markSeen]);

  const shown = filter === "all" ? alerts : alerts.filter((a) => a.kind === filter);
  const count = (k: AlertKind) => alerts.filter((a) => a.kind === k).length;

  return (
    <div style={{ maxWidth: 880 }}>
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {(["all", "gap", "shock", "risk", "brief"] as const).map((k) => {
          const active = filter === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              style={{
                ...bareButton,
                padding: "5px 11px",
                borderRadius: 7,
                fontSize: 13,
                background: active ? C.card2 : "transparent",
                border: `1px solid ${active ? C.border : "transparent"}`,
                color: active ? C.text : C.subtle,
              }}
            >
              {k === "all" ? "All" : KIND_LABEL[k]}
              <span style={{ color: C.faint, marginLeft: 6 }}>
                {k === "all" ? alerts.length : count(k)}
              </span>
            </button>
          );
        })}
      </div>

      <Card pad={false}>
        {shown.length === 0 && (
          <div style={{ fontSize: 14, color: C.subtle, padding: "28px 16px" }}>
            Nothing here yet. Alerts also post to the Telegram channel.
          </div>
        )}
        {shown.map((a, i) => {
          const target = KIND_PAGE[a.kind];
          const isNew = a.id > unreadFrom;
          return (
            <article
              key={a.id}
              style={{
                padding: "14px 16px",
                borderBottom: i < shown.length - 1 ? `1px solid ${C.border2}` : "none",
                boxShadow: isNew ? `inset 3px 0 0 ${C.accent}` : "none",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 6,
                  flexWrap: "wrap",
                }}
              >
                <Pill col={severityColor(a)}>{KIND_LABEL[a.kind]}</Pill>
                <span style={{ fontSize: 12, color: C.faint }}>
                  {timeAgo(Date.parse(a.createdAt))}
                  {isNew && " · new"}
                </span>
                {target && (
                  <span style={{ marginLeft: "auto" }}>
                    <LinkButton onClick={() => setPage(target)}>Open →</LinkButton>
                  </span>
                )}
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 6 }}>
                {a.title}
              </div>
              {a.kind === "brief" ? (
                <BriefBody brief={a} />
              ) : (
                <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>{a.body}</p>
              )}
            </article>
          );
        })}
      </Card>
    </div>
  );
}
