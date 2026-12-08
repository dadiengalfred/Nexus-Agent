import { loadRootEnvFile, parseEnv, redisEnvSchema } from "@repo/runtime";
import { createRedis } from "../src/index.ts";

loadRootEnvFile();

if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.log("redis: SKIPPED (set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in .env)");
  process.exit(0);
}

const redis = createRedis(parseEnv(redisEnvSchema, process.env));
const key = `smoke:${crypto.randomUUID()}`;
const started = Date.now();
try {
  await redis.set(key, { ok: true }, { ex: 30 });
  const value = await redis.get<{ ok: boolean }>(key);
  await redis.del(key);
  if (value?.ok !== true) throw new Error(`round-trip mismatch: ${JSON.stringify(value)}`);
  console.log(`redis: OK ${Date.now() - started}ms set/get/del round-trip`);
} catch (error) {
  console.log(`redis: FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
