import { UpstreamError } from "@repo/http";
import { describe, expect, it, vi } from "vitest";
import { CoinGeckoClient } from "../src/coingecko.ts";
import { HeliusClient } from "../src/helius.ts";

const json = (body: unknown) => new Response(JSON.stringify(body));
const noSleep = async () => {};

describe("CoinGeckoClient", () => {
  it("uses the demo base URL and header", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ solana: { usd: 123.45 } }));
    const client = new CoinGeckoClient(
      { COINGECKO_API_KEY: "demo-key", COINGECKO_PLAN: "demo" },
      { fetch: fetchImpl, sleep: noSleep },
    );

    const result = await client.simplePrice(["solana"]);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
    );
    expect(init?.headers).toMatchObject({ "x-cg-demo-api-key": "demo-key" });
    expect(result.data).toEqual({ solana: { usd: 123.45 } });
    expect(result.provenance).toMatchObject({
      source: "coingecko",
      endpoint: "simple/price",
      isFixture: false,
    });
  });

  it("uses the pro base URL and header", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json({ gecko_says: "(V3) To the Moon!" }));
    const client = new CoinGeckoClient(
      { COINGECKO_API_KEY: "pro-key", COINGECKO_PLAN: "pro" },
      { fetch: fetchImpl, sleep: noSleep },
    );

    await client.ping();

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://pro-api.coingecko.com/api/v3/ping");
    expect(init?.headers).toMatchObject({ "x-cg-pro-api-key": "pro-key" });
  });

  it("parses on-chain token responses and keeps decimals as strings", async () => {
    const client = new CoinGeckoClient(
      { COINGECKO_API_KEY: "k", COINGECKO_PLAN: "demo" },
      {
        sleep: noSleep,
        fetch: async () =>
          json({
            data: {
              id: "solana_EPjF",
              type: "token",
              attributes: {
                address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                name: "USD Coin",
                symbol: "USDC",
                decimals: 6,
                price_usd: "0.9998123",
                extra_field: true,
              },
            },
          }),
      },
    );

    const token = await client.onchainToken(
      "solana",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    );
    expect(token.data.attributes.price_usd).toBe("0.9998123");
    expect(token.provenance.endpoint).toBe(
      "onchain/networks/solana/tokens/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    );
  });
});

describe("HeliusClient", () => {
  const env = { HELIUS_API_KEY: "helius-key", SOLANA_CLUSTER: "mainnet" as const };

  it("sends JSON-RPC with the key in the query string", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      json({ jsonrpc: "2.0", id: 1, result: 4242 }),
    );
    const client = new HeliusClient(env, { fetch: fetchImpl, sleep: noSleep });

    await expect(client.getSlot()).resolves.toBe(4242);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://mainnet.helius-rpc.com/?api-key=helius-key");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      jsonrpc: "2.0",
      method: "getSlot",
      params: [{ commitment: "confirmed" }],
    });
  });

  it("raises RPC errors as non-retryable UpstreamError", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid param" } }),
    );
    const client = new HeliusClient(env, { fetch: fetchImpl, sleep: noSleep });

    const error = await client.getTokenLargestAccounts("bad").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ kind: "rpc", code: -32602, retryable: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("validates the result shape", async () => {
    const client = new HeliusClient(env, {
      sleep: noSleep,
      fetch: async () => json({ jsonrpc: "2.0", id: 1, result: { value: "nope" } }),
    });
    await expect(client.getTokenLargestAccounts("mint")).rejects.toMatchObject({ kind: "schema" });
  });
});
