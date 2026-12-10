import { AdminMe, AdminOverview, AdminTablePage, AdminUser, ApiError } from "@repo/contracts";
import { z } from "zod";
import { accessToken, Session, setSession } from "./session.ts";

/** Same origin in production (Caddy routes /v1 to the API); the dev server proxies it too. */
const API_BASE = import.meta.env.VITE_API_BASE ?? "";

export class ApiRequestError extends Error {
  override name = "ApiRequestError";
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function send(path: string, init: RequestInit | undefined, token: string | null) {
  const headers = new Headers(init?.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

async function refreshSession(refreshToken: string): Promise<Session | null> {
  const response = await fetch(`${API_BASE}/v1/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => null);
  // A network blip is not a sign-out: keep the session and let the next request retry.
  if (!response || response.status >= 500) throw new ApiRequestError("API unreachable", 0);
  if (!response.ok) return null;
  const parsed = Session.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response = await send(path, init, await accessToken(refreshSession));
  if (response.status === 401) {
    const token = await accessToken(refreshSession, true);
    response = token ? await send(path, init, token) : response;
    if (response.status === 401) setSession(null);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiError.safeParse(body);
    throw new ApiRequestError(
      parsed.success ? parsed.data.error.message : `Request failed (${response.status})`,
      response.status,
    );
  }
  return schema.parse(body);
}

export const api = {
  /** Signs in, then checks the account is on the admin allowlist before keeping the session. */
  signIn: async (email: string, password: string) => {
    const session = await request("/v1/auth/login", Session, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const check = await send("/v1/admin/me", undefined, session.accessToken);
    if (check.status === 403) {
      throw new ApiRequestError("This account is not allowed into the admin panel", 403);
    }
    if (!check.ok) throw new ApiRequestError(`Admin check failed (${check.status})`, check.status);
    setSession(session);
  },
  signOut: () => setSession(null),
  me: () => request("/v1/admin/me", AdminMe),
  overview: () => request("/v1/admin/overview", AdminOverview),
  users: () => request("/v1/admin/users", z.array(AdminUser)),
  table: (name: string, limit: number, offset: number) =>
    request(
      `/v1/admin/tables/${encodeURIComponent(name)}?${new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      })}`,
      AdminTablePage,
    ),
};
