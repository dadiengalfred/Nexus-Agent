import cors from "@fastify/cors";
import type { ApiError } from "@repo/contracts";
import type { CoinGeckoClient, HeliusClient } from "@repo/providers";
import type { Logger } from "@repo/runtime";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { type NexusRouteDeps, registerNexusRoutes } from "./nexus-routes.ts";

export interface AppDeps {
  logger: Logger;
  corsOrigins: string[];
  coingecko: Pick<CoinGeckoClient, "ping" | "plan">;
  helius: Pick<HeliusClient, "getSlot" | "cluster">;
  now?: () => number;
  /** Agent dashboard routes; omitted in tests that only cover the base app. */
  nexus?: NexusRouteDeps;
}

type ProviderStatus =
  | { ok: true; latencyMs: number; detail: string }
  | { ok: false; latencyMs: number; error: string };

const STATUS_TTL_MS = 30_000;
const STATUS_TIMEOUT_MS = 5_000;

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const now = deps.now ?? Date.now;
  const loggerInstance: FastifyBaseLogger = deps.logger;
  // The dashboard polls every few seconds; per-request logs would drown real events.
  const app = Fastify({ loggerInstance, disableRequestLogging: true });

  await app.register(cors, { origin: deps.corsOrigins, methods: ["GET", "POST", "PUT"] });

  app.setErrorHandler((error: { statusCode?: number; message: string }, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, "request failed");
    const body: ApiError = {
      error: {
        code: status >= 500 ? "internal_error" : "bad_request",
        message: status >= 500 ? "Internal server error" : error.message,
      },
    };
    return reply.status(status).send(body);
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ApiError = {
      error: { code: "not_found", message: `Route ${request.method} ${request.url} not found` },
    };
    return reply.status(404).send(body);
  });

  app.get("/health", async () => ({ status: "ok" }));

  // Upstream checks spend provider quota, so results are cached and calls are deduplicated.
  let cached: { at: number; value: Promise<Record<string, ProviderStatus>> } | undefined;
  app.get("/v1/status/providers", async () => {
    if (!cached || now() - cached.at > STATUS_TTL_MS) {
      cached = {
        at: now(),
        value: Promise.all([
          probe(now, async (signal) => (await deps.coingecko.ping(signal)).gecko_says),
          probe(now, async (signal) => `slot ${await deps.helius.getSlot(signal)}`),
        ]).then(([coingecko, helius]) => ({ coingecko, helius })),
      };
    }
    return {
      checkedAt: new Date(cached.at).toISOString(),
      coingecko: { plan: deps.coingecko.plan },
      helius: { cluster: deps.helius.cluster },
      providers: await cached.value,
    };
  });

  if (deps.nexus) registerNexusRoutes(app, deps.nexus);

  return app;
}

async function probe(
  now: () => number,
  run: (signal: AbortSignal) => Promise<string>,
): Promise<ProviderStatus> {
  const started = now();
  try {
    const detail = await run(AbortSignal.timeout(STATUS_TIMEOUT_MS));
    return { ok: true, latencyMs: now() - started, detail };
  } catch (error) {
    return {
      ok: false,
      latencyMs: now() - started,
      error: error instanceof Error ? error.message : "unknown error",
    };
  }
}
