import type { HttpClientOptions } from "@repo/http";
import type { LlmEnv } from "@repo/runtime";
import { type ChatRequest, type ChatResult, LlmClient } from "./client.ts";

/** What callers need from a model: one chat call plus the configured model for display. */
export interface ChatModel {
  readonly model: string;
  readonly provider: string;
  chat(request: ChatRequest): Promise<ChatResult>;
}

export interface FallbackOptions {
  /** How long the primary is skipped after it fails, so a dead or out-of-credit key costs one try. */
  cooldownMs?: number;
  now?: () => number;
  onFallback?: (event: { primary: string; fallback: string; error: unknown }) => void;
}

const DEFAULT_COOLDOWN_MS = 5 * 60_000;

/**
 * Sends each chat to the primary model and, when that call fails for any reason other than the
 * caller cancelling, repeats it on the fallback. Both speak the same OpenAI-compatible format, so
 * a conversation can switch providers between turns. `ChatResult.model` names who answered.
 */
export class FallbackLlm implements ChatModel {
  readonly #primary: ChatModel;
  readonly #fallback: ChatModel;
  readonly #cooldownMs: number;
  readonly #now: () => number;
  readonly #onFallback: FallbackOptions["onFallback"];
  #primaryBlockedUntil = 0;

  constructor(primary: ChatModel, fallback: ChatModel, options: FallbackOptions = {}) {
    this.#primary = primary;
    this.#fallback = fallback;
    this.#cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.#now = options.now ?? Date.now;
    this.#onFallback = options.onFallback;
  }

  get model(): string {
    return this.#primary.model;
  }

  get provider(): string {
    return this.#primary.provider;
  }

  get fallbackModel(): string {
    return this.#fallback.model;
  }

  get fallbackProvider(): string {
    return this.#fallback.provider;
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    if (this.#now() < this.#primaryBlockedUntil) return this.#fallback.chat(request);
    try {
      return await this.#primary.chat(request);
    } catch (error) {
      if (request.signal?.aborted) throw error;
      this.#primaryBlockedUntil = this.#now() + this.#cooldownMs;
      this.#onFallback?.({
        primary: this.#primary.model,
        fallback: this.#fallback.model,
        error,
      });
      return this.#fallback.chat(request);
    }
  }
}

/** The configured fallback endpoint, or null. Half a configuration is a mistake, not a default. */
export function fallbackEnvOf(env: LlmEnv): LlmEnv | null {
  const {
    LLM_FALLBACK_BASE_URL: baseUrl,
    LLM_FALLBACK_API_KEY: key,
    LLM_FALLBACK_MODEL: model,
  } = env;
  const set = [baseUrl, key, model].filter((v) => v !== undefined).length;
  if (set === 0) return null;
  if (!baseUrl || !key || !model) {
    throw new Error(
      "LLM_FALLBACK_BASE_URL, LLM_FALLBACK_API_KEY and LLM_FALLBACK_MODEL must be set together",
    );
  }
  return { ...env, LLM_BASE_URL: baseUrl, LLM_API_KEY: key, LLM_MODEL: model };
}

/** The primary client alone, or primary-with-fallback when a fallback endpoint is configured. */
export function createLlm(
  env: LlmEnv,
  options: FallbackOptions & { http?: Partial<HttpClientOptions> } = {},
): ChatModel & { fallbackModel?: string; fallbackProvider?: string } {
  const primary = new LlmClient(env, options.http);
  const fallbackEnv = fallbackEnvOf(env);
  return fallbackEnv
    ? new FallbackLlm(primary, new LlmClient(fallbackEnv, options.http), options)
    : primary;
}
