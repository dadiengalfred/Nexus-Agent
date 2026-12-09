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

/** SPL Token and Token-2022: a wallet can hold accounts under either program. */
export const TOKEN_PROGRAMS = {
  spl: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  token2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
} as const;

const ParsedTokenAccountInfo = z.object({
  mint: z.string(),
  owner: z.string(),
  tokenAmount: z.object({ amount: z.string(), decimals: z.number().int() }),
});

const ParsedTokenAccountData = z.object({
  program: z.string(),
  parsed: z.object({ type: z.string(), info: z.unknown() }),
});

const OwnerTokenAccounts = z.object({
  context: z.object({ slot: z.number() }),
  value: z.array(
    z.object({
      pubkey: z.string(),
      account: z.object({ data: ParsedTokenAccountData, owner: z.string() }),
    }),
  ),
});

const Balance = z.object({ context: z.object({ slot: z.number() }), value: z.number().int() });

const MultipleAccounts = z.object({
  context: z.object({ slot: z.number() }),
  value: z.array(
    z
      .object({
        owner: z.string(),
        data: z.union([ParsedTokenAccountData, z.array(z.string()), z.string()]),
      })
      .nullable(),
  ),
});

export interface OwnedTokenAccount {
  address: string;
  mint: string;
  owner: string;
  /** Raw integer amount as a string. */
  amount: string;
  decimals: number;
  program: string;
}

/** System Program: a wallet's own account is owned by it; anything else is program-controlled. */
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

const AccountPrograms = z.object({
  context: z.object({ slot: z.number() }),
  value: z.array(z.object({ owner: z.string(), lamports: z.number() }).nullable()),
});

export interface AccountProgram {
  address: string;
  /** Program that owns the account; null when the account does not exist (e.g. a PDA authority). */
  program: string | null;
}

export interface TokenAccountOwner {
  address: string;
  /** Wallet or program that owns the token account; null when not a parsed token account. */
  owner: string | null;
}

/** Keeps only parsed SPL token accounts; anything else (closed, unparsed) is dropped, not guessed. */
function tokenAccountInfo(data: unknown): z.infer<typeof ParsedTokenAccountInfo> | null {
  const parsed = ParsedTokenAccountData.safeParse(data);
  if (!parsed.success || parsed.data.parsed.type !== "account") return null;
  const info = ParsedTokenAccountInfo.safeParse(parsed.data.parsed.info);
  return info.success ? info.data : null;
}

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

  /** Native SOL balance in lamports, with the slot it was read at. */
  async getBalance(
    owner: string,
    signal?: AbortSignal,
  ): Promise<{ lamports: bigint; slot: number }> {
    const result = await this.rpc(
      "getBalance",
      [owner, { commitment: "confirmed" }],
      Balance,
      signal,
    );
    return { lamports: BigInt(result.value), slot: result.context.slot };
  }

  /** Every token account a wallet owns under one token program. */
  async getTokenAccountsByOwner(
    owner: string,
    programId: string,
    signal?: AbortSignal,
  ): Promise<{ accounts: OwnedTokenAccount[]; slot: number }> {
    const result = await this.rpc(
      "getTokenAccountsByOwner",
      [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }],
      OwnerTokenAccounts,
      signal,
    );
    const accounts: OwnedTokenAccount[] = [];
    for (const item of result.value) {
      const info = tokenAccountInfo(item.account.data);
      if (!info) continue;
      accounts.push({
        address: item.pubkey,
        mint: info.mint,
        owner: info.owner,
        amount: info.tokenAmount.amount,
        decimals: info.tokenAmount.decimals,
        program: item.account.owner,
      });
    }
    return { accounts, slot: result.context.slot };
  }

  /** Which program owns each account; used to tell wallets from pools and vaults. ≤100 per call. */
  async getAccountPrograms(addresses: string[], signal?: AbortSignal): Promise<AccountProgram[]> {
    if (addresses.length > 100) throw new RangeError("getAccountPrograms takes at most 100");
    if (addresses.length === 0) return [];
    const result = await this.rpc(
      "getMultipleAccounts",
      [
        addresses,
        { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" },
      ],
      AccountPrograms,
      signal,
    );
    return addresses.map((address, i) => ({ address, program: result.value[i]?.owner ?? null }));
  }

  /** Resolves who owns each token account (up to 100 per call, the RPC limit). */
  async getTokenAccountOwners(
    addresses: string[],
    signal?: AbortSignal,
  ): Promise<TokenAccountOwner[]> {
    if (addresses.length > 100) throw new RangeError("getTokenAccountOwners takes at most 100");
    if (addresses.length === 0) return [];
    const result = await this.rpc(
      "getMultipleAccounts",
      [addresses, { encoding: "jsonParsed", commitment: "confirmed" }],
      MultipleAccounts,
      signal,
    );
    return addresses.map((address, i) => {
      const account = result.value[i];
      return { address, owner: account ? (tokenAccountInfo(account.data)?.owner ?? null) : null };
    });
  }
}
