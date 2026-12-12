import { AdminStore, createDb, NexusStore } from "@repo/db";
import { PROMPT_VERSION } from "@repo/nexus";
import { CoinGeckoClient, HeliusClient } from "@repo/providers";
import {
  apiEnvSchema,
  coingeckoEnvSchema,
  createLogger,
  databaseEnvSchema,
  heliusEnvSchema,
  llmEnvSchema,
  loadRootEnvFile,
  nexusEnvSchema,
  onShutdown,
  parseEnv,
  runtimeEnvSchema,
  supabaseEnvSchema,
} from "@repo/runtime";
import { buildApp } from "./app.ts";
import { createSupabaseAuth } from "./auth.ts";
import { cached } from "./cached.ts";

loadRootEnvFile();

const env = parseEnv(
  runtimeEnvSchema
    .extend(apiEnvSchema.shape)
    .extend(databaseEnvSchema.shape)
    .extend(supabaseEnvSchema.pick({ SUPABASE_URL: true, SUPABASE_PUBLISHABLE_KEY: true }).shape)
    .extend(coingeckoEnvSchema.shape)
    .extend(heliusEnvSchema.shape)
    .extend(
      llmEnvSchema.pick({
        LLM_BASE_URL: true,
        LLM_MODEL: true,
        LLM_FALLBACK_BASE_URL: true,
        LLM_FALLBACK_MODEL: true,
      }).shape,
    )
    .extend(nexusEnvSchema.shape),
);
const logger = createLogger("api", env);
const sql = createDb(env.DATABASE_URL);
const coingecko = new CoinGeckoClient(env);
const helius = new HeliusClient(env);

const app = await buildApp({
  logger,
  corsOrigins: env.API_CORS_ORIGINS,
  coingecko,
  helius,
  auth: createSupabaseAuth({
    supabaseUrl: env.SUPABASE_URL,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
    adminToken: env.NEXUS_ADMIN_TOKEN ?? null,
  }),
  nexus: {
    store: new NexusStore(sql),
    // The dashboard polls every few seconds; upstream lookups are cached so polling is free.
    solPrice: cached(
      60_000,
      async () => (await coingecko.simplePrice(["solana"])).data.solana?.usd ?? null,
      logger,
    ),
    slot: cached(15_000, () => helius.getSlot(AbortSignal.timeout(5_000)), logger),
    config: {
      intervalMs: env.NEXUS_INTERVAL_MINUTES * 60_000,
      manualCooldownMs: env.NEXUS_MANUAL_COOLDOWN_SECONDS * 1000,
      cluster: env.SOLANA_CLUSTER,
      coingeckoPlan: env.COINGECKO_PLAN,
      model: env.LLM_MODEL,
      llmProvider: new URL(env.LLM_BASE_URL).host,
      fallbackModel: env.LLM_FALLBACK_MODEL ?? null,
      fallbackProvider: env.LLM_FALLBACK_BASE_URL ? new URL(env.LLM_FALLBACK_BASE_URL).host : null,
      promptVersion: PROMPT_VERSION,
      adminToken: env.NEXUS_ADMIN_TOKEN ?? null,
    },
    now: Date.now,
  },
  admin: { store: new AdminStore(sql), adminEmails: env.NEXUS_ADMIN_EMAILS, now: Date.now },
  demoEmail: env.NEXUS_DEMO_EMAIL,
});

onShutdown(logger, async () => {
  await app.close();
  await sql.end({ timeout: 5 });
});

await app.listen({ port: env.API_PORT, host: env.API_HOST });
