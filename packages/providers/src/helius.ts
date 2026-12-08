import { HttpClient, type HttpClientOptions, RateLimiter, UpstreamError } from "@repo/http";
import type { HeliusEnv } from "@repo/runtime";
import { z } from "zod";

const RPC_URLS = {
  mainnet: "https://mainnet.helius-rpc.com/",
  devnet: "https://devnet.helius-rpc.com/",
} as const;

const DEFAULT_RPM = 600;

const RpcEnvelope = z.union([
  z.object({
    jsonrpc: z.literal("2.0"),
    id: z.union([z.string(), z.number()]),
    result: z.unknown(),
  }),
  z.object({
    jsonrpc: z.literal("2.0"),
    id: z.union([z.string(), z.number(), z.null()]),
    error: z.object({ code: z.number(), message: z.string(), data: z.unknown().optional() }),
  }),
]);

const TokenAccountBalance = z.object({
  address: z.string(),
  /** Raw integer amount as a string; never convert through floating point. */
  amount: z.string(),
  decimals: z.number().int(),
  uiAmountString: z.string(),
});

const TokenLargestAccounts = z.object({
  context: z.object({ slot: z.number() }),
  value: z.array(TokenAccountBalance),
});

const TokenSupply = z.object({
  context: z.object({ slot: z.number() }),
  value: z.object({ amount: z.string(), decimals: z.number().int() }),
});

export type TokenSupply = z.infer<typeof TokenSupply>;
export type TokenAccountBalance = z.infer<typeof TokenAccountBalance>;
export type TokenLargestAccounts = z.infer<typeof TokenLargestAccounts>;

export class HeliusClient {
  readonly cluster: HeliusEnv["SOLANA_CLUSTER"];
  readonly #http: HttpClient;
  #nextId = 1;

  constructor(env: HeliusEnv, overrides: Partial<HttpClientOptions> = {}) {
    this.cluster = env.SOLANA_CLUSTER;
    this.#http = new HttpClient({
      service: "helius",
      baseUrl: RPC_URLS[env.SOLANA_CLUSTER],
      defaultQuery: { "api-key": env.HELIUS_API_KEY },
      rateLimiter: new RateLimiter(DEFAULT_RPM),
      ...overrides,
    });
  }

  /** JSON-RPC call. Only use for read methods: requests are retried on transient failure. */
  async rpc<T>(
    method: string,
    params: unknown[],
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const envelope = await this.#http.request({
      method: "POST",
      path: "",
      body: { jsonrpc: "2.0", id: this.#nextId++, method, params },
      schema: RpcEnvelope,
      ...(signal && { signal }),
    });

    if ("error" in envelope) {
      throw new UpstreamError(`helius ${method} failed: ${envelope.error.message}`, {
        service: "helius",
        kind: "rpc",
        url: method,
        code: envelope.error.code,
      });
    }

    const parsed = schema.safeParse(envelope.result);
    if (!parsed.success) {
      throw new UpstreamError(`helius ${method} result did not match expected shape`, {
        service: "helius",
        kind: "schema",
        url: method,
        cause: parsed.error,
      });
    }
    return parsed.data;
  }

  getHealth(signal?: AbortSignal): Promise<string> {
    return this.rpc("getHealth", [], z.string(), signal);
  }

  getSlot(signal?: AbortSignal): Promise<number> {
    return this.rpc("getSlot", [{ commitment: "confirmed" }], z.number().int(), signal);
  }

  /** Top token accounts (not owners) for a mint. Capped by the RPC, typically 20. */
  getTokenLargestAccounts(mint: string, signal?: AbortSignal): Promise<TokenLargestAccounts> {
    return this.rpc(
      "getTokenLargestAccounts",
      [mint, { commitment: "confirmed" }],
      TokenLargestAccounts,
      signal,
    );
  }

  getTokenSupply(mint: string, signal?: AbortSignal): Promise<TokenSupply> {
    return this.rpc("getTokenSupply", [mint, { commitment: "confirmed" }], TokenSupply, signal);
  }
}
