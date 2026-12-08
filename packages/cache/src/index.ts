import type { RedisEnv } from "@repo/runtime";
import { Redis } from "@upstash/redis";

export type { Redis };

/**
 * Upstash Redis over its REST API: no connection pool to manage, safe in
 * long-running servers and serverless alike. Every command is billed, so use it
 * for caching, dedup keys, locks and rate limits, never for polling job queues
 * (jobs live in Supabase Queues).
 */
export function createRedis(env: RedisEnv): Redis {
  return new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
    automaticDeserialization: true,
  });
}
