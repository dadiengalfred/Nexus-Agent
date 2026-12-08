import type { Alert } from "@repo/contracts";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api.ts";

const POLL_MS = 15_000;
const SEEN_KEY = "nexus.alerts.seenId";

function readSeen(): number {
  const raw = Number(localStorage.getItem(SEEN_KEY));
  return Number.isFinite(raw) ? raw : 0;
}

/** Polls the alert feed; "unread" is per browser (no accounts yet), kept in localStorage. */
export function useAlerts() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [seenId, setSeenId] = useState<number>(() => readSeen());

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const next = await api.alerts();
        if (live) setAlerts(next);
      } catch (e) {
        console.warn("Failed to fetch alerts", e);
      }
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const markSeen = useCallback(() => {
    const newest = alerts[0]?.id ?? 0;
    if (newest > seenId) {
      localStorage.setItem(SEEN_KEY, String(newest));
      setSeenId(newest);
    }
  }, [alerts, seenId]);

  const unread = alerts.filter((a) => a.id > seenId).length;
  return { alerts, unread, seenId, markSeen };
}
