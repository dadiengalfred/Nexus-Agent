import { HttpClient, type HttpClientOptions } from "@repo/http";
import type { LlmEnv } from "@repo/runtime";
import { z } from "zod";

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON string from the model. Untrusted: validate with `parseToolArguments`. */
  arguments: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  /** Model id as reported by the provider; record it with anything the model produced. */
  model: string;
  provider: string;
  content: string | null;
  toolCalls: ToolCall[];
  finishReason: string | null;
  usage: { promptTokens: number; completionTokens: number } | null;
}

const CompletionResponse = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable().optional(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .nullable()
            .optional(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .nullable()
    .optional(),
});

/**
 * Client for any OpenAI-compatible chat-completions endpoint (NVIDIA, DeepSeek,
 * OpenRouter, ...). Swapping providers is a config change, not a code change.
 */
export class LlmClient {
  readonly model: string;
  readonly provider: string;
  readonly #http: HttpClient;

  constructor(env: LlmEnv, overrides: Partial<HttpClientOptions> = {}) {
    this.model = env.LLM_MODEL;
    this.provider = new URL(env.LLM_BASE_URL).host;
    this.#http = new HttpClient({
      service: "llm",
      baseUrl: env.LLM_BASE_URL,
      headers: { authorization: `Bearer ${env.LLM_API_KEY}` },
      timeoutMs: env.LLM_TIMEOUT_MS,
      maxAttempts: 2,
      ...overrides,
    });
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const response = await this.#http.request({
      method: "POST",
      path: "chat/completions",
      schema: CompletionResponse,
      ...(request.signal && { signal: request.signal }),
      body: {
        model: this.model,
        messages: request.messages.map(toWireMessage),
        ...(request.tools?.length && {
          tools: request.tools.map((tool) => ({ type: "function", function: tool })),
          tool_choice: request.toolChoice ?? "auto",
        }),
        ...(request.temperature !== undefined && { temperature: request.temperature }),
        ...(request.maxTokens !== undefined && { max_tokens: request.maxTokens }),
      },
    });

    // Only the first choice is used. Provider-specific extras such as DeepSeek's
    // `reasoning_content` are deliberately dropped: hidden reasoning is never stored or shown.
    const choice = response.choices[0] as (typeof response.choices)[number];
    return {
      model: response.model ?? this.model,
      provider: this.provider,
      content: choice.message.content ?? null,
      toolCalls: (choice.message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        arguments: call.function.arguments,
      })),
      finishReason: choice.finish_reason ?? null,
      usage: response.usage
        ? {
            promptTokens: response.usage.prompt_tokens,
            completionTokens: response.usage.completion_tokens,
          }
        : null,
    };
  }
}

function toWireMessage(message: ChatMessage) {
  switch (message.role) {
    case "tool":
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    case "assistant":
      return {
        role: "assistant",
        content: message.content,
        ...(message.toolCalls?.length && {
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: call.arguments },
          })),
        }),
      };
    default:
      return message;
  }
}

export type ToolArgumentsResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Model output is untrusted input. Parse and validate tool arguments before any
 * tool runs; the error string is safe to send back to the model as a tool result.
 */
export function parseToolArguments<T>(
  call: ToolCall,
  schema: z.ZodType<T>,
): ToolArgumentsResult<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(call.arguments || "{}");
  } catch {
    return { ok: false, error: `Arguments for ${call.name} are not valid JSON` };
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: `Invalid arguments for ${call.name}: ${z.prettifyError(parsed.error)}` };
}
