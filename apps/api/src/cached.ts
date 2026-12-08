import type { Logger } from "@repo/runtime";

/**
 * Memoizes an upstream lookup for `ttlMs`, sharing one in-flight request. Failures resolve to
 * null (and are not cached for long) so a provider outage degrades a card instead of the page.
 */
export function cached<T>(
  ttlMs: number,
  load: () => Promise<T>,
  logger: Pick<Logger, "warn">,
  now: () => number = Date.now,
): () => Promise<T | null> {
  let entry: { at: number; value: Promise<T | null> } | undefined;
  return () => {
    if (!entry || now() - entry.at > ttlMs) {
      const at = now();
      entry = {
        at,
        value: load().catch((error: unknown) => {
          logger.warn({ err: error }, "cached upstream lookup failed");
          if (entry?.at === at) entry = { at: at - ttlMs + 5_000, value: Promise.resolve(null) };
          return null;
        }),
      };
    }
    return entry.value;
  };
}
