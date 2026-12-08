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

export const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:4000";

export class ApiRequestError extends Error {
  override name = "ApiRequestError";
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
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
