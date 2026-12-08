import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { LlmClient, parseToolArguments } from "../src/client.ts";

const env = {
  LLM_BASE_URL: "https://integrate.api.nvidia.com/v1",
  LLM_API_KEY: "test-key",
  LLM_MODEL: "some/model",
  LLM_TIMEOUT_MS: 1000,
};

describe("LlmClient.chat", () => {
  it("sends OpenAI-compatible requests and normalizes tool calls", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            model: "some/model-2026",
            choices: [
              {
                finish_reason: "tool_calls",
                message: {
                  content: null,
                  reasoning_content: "hidden",
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: { name: "getPrice", arguments: '{"id":"solana"}' },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 12, completion_tokens: 5 },
          }),
        ),
    );
    const client = new LlmClient(env, { fetch: fetchImpl });

    const result = await client.chat({
      messages: [
        { role: "user", content: "price?" },
        {
          role: "assistant",
          content: null,
          toolCalls: [{ id: "c0", name: "noop", arguments: "{}" }],
        },
        { role: "tool", toolCallId: "c0", content: "done" },
      ],
      tools: [{ name: "getPrice", description: "Get a price", parameters: { type: "object" } }],
      maxTokens: 50,
    });

    expect(result).toEqual({
      model: "some/model-2026",
      provider: "integrate.api.nvidia.com",
      content: null,
      toolCalls: [{ id: "call_1", name: "getPrice", arguments: '{"id":"solana"}' }],
      finishReason: "tool_calls",
      usage: { promptTokens: 12, completionTokens: 5 },
    });
    expect(JSON.stringify(result)).not.toContain("hidden");

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect(init?.headers).toMatchObject({ authorization: "Bearer test-key" });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "some/model",
      max_tokens: 50,
      tool_choice: "auto",
      tools: [{ type: "function", function: { name: "getPrice" } }],
    });
    expect(body.messages[1].tool_calls[0]).toEqual({
      id: "c0",
      type: "function",
      function: { name: "noop", arguments: "{}" },
    });
    expect(body.messages[2]).toEqual({ role: "tool", tool_call_id: "c0", content: "done" });
  });

  it("omits tools when none are given", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] })),
    );
    const client = new LlmClient(env, { fetch: fetchImpl });

    const result = await client.chat({ messages: [{ role: "user", content: "hi" }] });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(result).toMatchObject({ content: "hi", model: "some/model", usage: null });
  });
});

describe("parseToolArguments", () => {
  const schema = z.object({ id: z.string() });
  const call = (args: string) => ({ id: "1", name: "getPrice", arguments: args });

  it("returns validated arguments", () => {
    expect(parseToolArguments(call('{"id":"solana"}'), schema)).toEqual({
      ok: true,
      value: { id: "solana" },
    });
  });

  it("reports malformed JSON and schema violations without throwing", () => {
    expect(parseToolArguments(call("{oops"), schema)).toMatchObject({ ok: false });
    const invalid = parseToolArguments(call('{"id":3}'), schema);
    expect(invalid.ok).toBe(false);
    expect(!invalid.ok && invalid.error).toMatch(/getPrice/);
  });
});
