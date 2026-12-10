import { useSyncExternalStore } from "react";
import { z } from "zod";

export const Session = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
  user: z.object({ id: z.string(), email: z.string().nullable() }),
});
export type Session = z.infer<typeof Session>;

// Separate from the Nexus dashboard's key: signing out of one must not sign out the other.
const KEY = "nexus.admin.session";
const REFRESH_MARGIN_MS = 60_000;

let current: Session | null = load();
const listeners = new Set<() => void>();

function load(): Session | null {
  try {
    const parsed = Session.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function setSession(next: Session | null): void {
  current = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  for (const listener of listeners) listener();
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

let refreshing: Promise<Session | null> | null = null;

/** Concurrent callers share one refresh: Supabase rotates refresh tokens on use. */
export async function accessToken(
  refresh: (refreshToken: string) => Promise<Session | null>,
  force = false,
): Promise<string | null> {
  const session = current;
  if (!session) return null;
  if (!force && session.expiresAt - Date.now() > REFRESH_MARGIN_MS) return session.accessToken;
  refreshing ??= refresh(session.refreshToken).finally(() => {
    refreshing = null;
  });
  const next = await refreshing;
  if (current === session) setSession(next);
  return next?.accessToken ?? null;
}
