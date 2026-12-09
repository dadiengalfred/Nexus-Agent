import {
  AgentStatus,
  Alert,
  ApiError,
  GapReport,
  MarketRow,
  PositionCheck,
  RunDetail,
  RunSummary,
  SettingsRecord,
} from "@repo/contracts";
import { z } from "zod";
import { navigate } from "./route.ts";
import { accessToken, Session, setSession } from "./session.ts";

export const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:4000";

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
  // A network blip is not a sign-out: keep the session and let the next poll retry.
  if (!response || response.status >= 500) throw new ApiRequestError("API unreachable", 0);
  if (!response.ok) return null;
  const parsed = Session.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response = await send(path, init, await accessToken(refreshSession));
  if (response.status === 401) {
    // The token may have been revoked or rotated early; one refresh, then give up and sign out.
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
  // The API is ours, but the browser still validates: a contract drift shows as an error, not NaN.
  return schema.parse(body);
}

export const api = {
  signIn: async (email: string, password: string) =>
    setSession(
      await request("/v1/auth/login", Session, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    ),
  signUp: async (email: string, password: string) =>
    setSession(
      await request("/v1/auth/signup", Session, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    ),
  changePassword: (currentPassword: string, newPassword: string) =>
    request("/v1/auth/password", z.object({ ok: z.literal(true) }), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  signOut: () => {
    setSession(null);
    navigate("landing", { replace: true });
  },
  runs: () => request("/v1/runs?limit=500", z.array(RunSummary)),
  run: (id: number) => request(`/v1/runs/${id}`, RunDetail),
  status: () => request("/v1/status", AgentStatus),
  settings: () => request("/v1/settings", SettingsRecord),
  markets: () => request("/v1/markets", z.array(MarketRow)),
  gaps: () => request("/v1/gaps", GapReport),
  alerts: () => request("/v1/alerts?limit=100", z.array(Alert)),
  position: (mint: string, amountUsd: number) =>
    request(
      `/v1/position?${new URLSearchParams({ mint, amountUsd: String(amountUsd) })}`,
      PositionCheck,
    ),
  startRun: (mint?: string) =>
    request("/v1/runs", z.object({ id: z.number(), symbol: z.string(), mint: z.string() }), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mint ? { mint } : {}),
    }),
};
