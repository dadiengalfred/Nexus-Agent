import cors from "@fastify/cors";
import type { ApiError } from "@repo/contracts";
import type { CoinGeckoClient, HeliusClient } from "@repo/providers";
import type { Logger } from "@repo/runtime";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyReply } from "fastify";
import { z } from "zod";
import { type AdminRouteDeps, registerAdminRoutes } from "./admin-routes.ts";
import { AuthError, type AuthGate } from "./auth.ts";
import { type NexusRouteDeps, registerNexusRoutes } from "./nexus-routes.ts";

export interface AppDeps {
  logger: Logger;
  corsOrigins: string[];
  coingecko: Pick<CoinGeckoClient, "ping" | "plan">;
  helius: Pick<HeliusClient, "getSlot" | "cluster">;
  now?: () => number;
  /** Every route except health and sign-in requires a signed-in user. */
  auth: AuthGate;
  /** Agent dashboard routes; omitted in tests that only cover the base app. */
  nexus?: NexusRouteDeps;
  /** Internal admin panel routes; omitted in tests that only cover the base app. */
  admin?: AdminRouteDeps;
  /** Shared judge account whose password is public; it may not change it. */
  demoEmail?: string | null;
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

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (request.method === "OPTIONS" || path === "/health" || path.startsWith("/v1/auth/")) {
      return;
    }
    const user = await deps.auth.authenticate(request.headers.authorization);
    if (!user) return deny(reply, 401, "unauthorized", "Sign in to use Nexus");
    if (request.method !== "GET" && user.role !== "admin") {
      return deny(reply, 403, "forbidden", "This account is view-only");
    }
  });

  app.post("/v1/auth/login", async (request, reply) => {
    const body = LoginBody.safeParse(request.body);
    if (!body.success) return deny(reply, 400, "bad_request", "Email and password are required");
    return session(reply, () => deps.auth.signIn(body.data.email, body.data.password));
  });

  app.post("/v1/auth/signup", async (request, reply) => {
    const body = SignupBody.safeParse(request.body);
    if (!body.success) {
      return deny(
        reply,
        400,
        "bad_request",
        "A valid email and a password of 8+ characters are required",
      );
    }
    return session(reply, () => deps.auth.signUp(body.data.email, body.data.password));
  });

  // Under /v1/auth/ so the gate skips it, but it checks the session itself; viewers may use it.
  app.post("/v1/auth/password", async (request, reply) => {
    const user = await deps.auth.authenticate(request.headers.authorization);
    if (!user) return deny(reply, 401, "unauthorized", "Sign in to use Nexus");
    if (deps.demoEmail && user.email?.toLowerCase() === deps.demoEmail) {
      return deny(reply, 403, "forbidden", "The shared judge account's password can't be changed");
    }
    const body = PasswordBody.safeParse(request.body);
    if (!body.success) {
      return deny(reply, 400, "bad_request", "The new password needs 8 or more characters");
    }
    return session(reply, async () => {
      await deps.auth.changePassword(user, body.data.currentPassword, body.data.newPassword);
      return { ok: true };
    });
  });

  app.post("/v1/auth/refresh", async (request, reply) => {
    const body = RefreshBody.safeParse(request.body);
    if (!body.success) return deny(reply, 400, "bad_request", "refreshToken is required");
    return session(reply, () => deps.auth.refresh(body.data.refreshToken));
  });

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
  if (deps.admin) registerAdminRoutes(app, deps.auth, deps.admin);

  return app;
}

const LoginBody = z.object({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(512),
});
const SignupBody = z.object({
  email: z.email().max(320),
  password: z.string().min(8).max(72),
});
const PasswordBody = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(8).max(72),
});
const RefreshBody = z.object({ refreshToken: z.string().min(1).max(4096) });

const AUTH_ERROR_CODES = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  409: "conflict",
  429: "rate_limited",
  502: "upstream_unavailable",
} as const;

async function session(reply: FastifyReply, start: () => Promise<unknown>) {
  try {
    return await start();
  } catch (error) {
    if (error instanceof AuthError) {
      return deny(reply, error.status, AUTH_ERROR_CODES[error.status], error.message);
    }
    throw error;
  }
}

function deny(reply: FastifyReply, status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return reply.status(status).send(body);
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
