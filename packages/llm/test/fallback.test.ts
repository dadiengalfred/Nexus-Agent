import { describe, expect, it, vi } from "vitest";
import type { ChatRequest, ChatResult } from "../src/client.ts";
import { type ChatModel, createLlm, FallbackLlm, fallbackEnvOf } from "../src/fallback.ts";

const request: ChatRequest = { messages: [{ role: "user", content: "hi" }] };

function model(name: string, impl: () => Promise<ChatResult>): ChatModel & { calls: number } {
  const m = {
    model: name,
    provider: `${name}.example`,
    calls: 0,
    chat: vi.fn(async () => {
      m.calls++;
      return impl();
    }),
  };
  return m;
}

const answer = (name: string): ChatResult => ({
  model: name,
  provider: `${name}.example`,
  content: "ok",
  toolCalls: [],
  finishReason: "stop",
  usage: null,
});

describe("FallbackLlm", () => {
  it("uses the primary while it works", async () => {
    const primary = model("openai", async () => answer("openai"));
    const fallback = model("nvidia", async () => answer("nvidia"));
    const llm = new FallbackLlm(primary, fallback);

    expect((await llm.chat(request)).model).toBe("openai");
    expect(fallback.calls).toBe(0);
    expect(llm.model).toBe("openai");
    expect(llm.fallbackModel).toBe("nvidia");
  });

  it("repeats a failed call on the fallback and skips the primary during the cooldown", async () => {
    let t = 0;
    const primary = model("openai", async () => {
      throw new Error("429 insufficient_quota");
    });
    const fallback = model("nvidia", async () => answer("nvidia"));
    const onFallback = vi.fn();
    const llm = new FallbackLlm(primary, fallback, { cooldownMs: 1000, now: () => t, onFallback });

    expect((await llm.chat(request)).model).toBe("nvidia");
    expect(onFallback).toHaveBeenCalledOnce();

    t = 500;
    expect((await llm.chat(request)).model).toBe("nvidia");
    expect(primary.calls).toBe(1);

    t = 1500;
    await llm.chat(request);
    expect(primary.calls).toBe(2);
  });

  it("does not fall back when the caller cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const primary = model("openai", async () => {
      throw new Error("aborted");
    });
    const fallback = model("nvidia", async () => answer("nvidia"));
    const llm = new FallbackLlm(primary, fallback);

    await expect(llm.chat({ ...request, signal: controller.signal })).rejects.toThrow("aborted");
    expect(fallback.calls).toBe(0);
  });

  it("surfaces the fallback's error when both fail", async () => {
    const primary = model("openai", async () => {
      throw new Error("primary down");
    });
    const fallback = model("nvidia", async () => {
      throw new Error("fallback down");
    });
    await expect(new FallbackLlm(primary, fallback).chat(request)).rejects.toThrow("fallback down");
  });
});

const base = {
  LLM_BASE_URL: "https://api.openai.com/v1",
  LLM_API_KEY: "primary-key",
  LLM_MODEL: "primary-model",
  LLM_TIMEOUT_MS: 1000,
};

describe("fallback configuration", () => {
  it("is off when no fallback variable is set", () => {
    expect(fallbackEnvOf(base)).toBeNull();
    expect(createLlm(base)).not.toBeInstanceOf(FallbackLlm);
  });

  it("rejects half a configuration", () => {
    expect(() => fallbackEnvOf({ ...base, LLM_FALLBACK_MODEL: "x" })).toThrow(/set together/);
  });

  it("builds a primary-with-fallback client when fully configured", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.openai.com")) {
        return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({
          model: "nvidia/model",
          choices: [{ finish_reason: "stop", message: { content: "hello" } }],
        }),
      );
    });
    const llm = createLlm(
      {
        ...base,
        LLM_FALLBACK_BASE_URL: "https://integrate.api.nvidia.com/v1",
        LLM_FALLBACK_API_KEY: "fallback-key",
        LLM_FALLBACK_MODEL: "nvidia/model",
      },
      { http: { fetch: fetchImpl, maxAttempts: 1 } },
    );

    const result = await llm.chat(request);
    expect(result.model).toBe("nvidia/model");
    expect(result.provider).toBe("integrate.api.nvidia.com");
    expect(llm.fallbackModel).toBe("nvidia/model");
    const auth = fetchImpl.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get("authorization"),
    );
    expect(auth).toEqual(["Bearer primary-key", "Bearer fallback-key"]);
  });
});
