import { useSyncExternalStore } from "react";
import { z } from "zod";

export const Session = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
  user: z.object({
    id: z.string(),
    email: z.string().nullable(),
    role: z.enum(["admin", "viewer"]),
  }),
});
export type Session = z.infer<typeof Session>;

const KEY = "nexus.session";
/** Refresh a little before expiry so a poll never goes out with a token about to lapse. */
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

export function getSession(): Session | null {
  return current;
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

/**
 * A usable access token, refreshing it first when it is close to expiry. Concurrent callers share
 * one refresh: Supabase rotates refresh tokens, so two parallel refreshes would sign the user out.
 */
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
