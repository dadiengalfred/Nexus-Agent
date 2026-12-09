import { createDb, NexusStore } from "@repo/db";
import { createLlm } from "@repo/llm";
import { CoinGeckoClient, HeliusClient, TelegramClient } from "@repo/providers";
import {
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
  telegramEnvSchema,
} from "@repo/runtime";
import { nexusJobs } from "./nexus-jobs.ts";
import { runJobs } from "./scheduler.ts";

loadRootEnvFile();

const env = parseEnv(
  runtimeEnvSchema
    .extend(databaseEnvSchema.shape)
    .extend(coingeckoEnvSchema.shape)
    .extend(heliusEnvSchema.shape)
    .extend(llmEnvSchema.shape)
    .extend(nexusEnvSchema.shape),
);
// Parsed on its own so the both-or-neither rule applies.
const telegramEnv = parseEnv(telegramEnvSchema);
const logger = createLogger("worker", env);
const sql = createDb(env.DATABASE_URL);
const store = new NexusStore(sql);

const jobs = nexusJobs({
  store,
  coingecko: new CoinGeckoClient(env),
  helius: new HeliusClient(env),
  llm: createLlm(env, {
    onFallback: ({ primary, fallback, error }) =>
      logger.warn({ primary, fallback, err: error }, "primary model failed; using fallback"),
  }),
  logger,
  intervalMinutes: env.NEXUS_INTERVAL_MINUTES,
  pollSeconds: env.NEXUS_POLL_SECONDS,
  gapScanSeconds: env.NEXUS_GAP_SCAN_SECONDS,
  gapThreshold: {
    minNetGapPct: env.NEXUS_GAP_ALERT_NET_PCT,
    minProfitUsd: env.NEXUS_GAP_ALERT_MIN_PROFIT_USD,
  },
  briefHourUtc: env.NEXUS_BRIEF_HOUR_UTC,
  telegram:
    telegramEnv.TELEGRAM_BOT_TOKEN && telegramEnv.TELEGRAM_CHAT_ID
      ? new TelegramClient({
          botToken: telegramEnv.TELEGRAM_BOT_TOKEN,
          chatId: telegramEnv.TELEGRAM_CHAT_ID,
        })
      : null,
  dashboardUrl: telegramEnv.PUBLIC_DASHBOARD_URL ?? null,
});

let running: Promise<void> | undefined;
const signal = onShutdown(logger, async () => {
  await running;
  await sql.end({ timeout: 5 });
});

logger.info(
  { jobs: jobs.map((job) => job.name), telegram: telegramEnv.TELEGRAM_BOT_TOKEN !== undefined },
  "worker started",
);
running = runJobs(jobs, logger, signal);
