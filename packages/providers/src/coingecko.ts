import type { Provenance } from "@repo/contracts";
import { HttpClient, type HttpClientOptions, RateLimiter } from "@repo/http";
import type { CoingeckoEnv } from "@repo/runtime";
import { z } from "zod";

const PLANS = {
  demo: { baseUrl: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key", rpm: 30 },
  pro: { baseUrl: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key", rpm: 250 },
} as const;

/** On-chain endpoints return decimals as strings; keep them as strings to avoid float loss. */
const DecimalString = z.string().nullable();

const OnchainToken = z.object({
  data: z.object({
    id: z.string(),
    type: z.string(),
    attributes: z.looseObject({
      address: z.string(),
      name: z.string().nullable(),
      symbol: z.string().nullable(),
      decimals: z.number().int().nullable(),
      price_usd: DecimalString,
      total_reserve_in_usd: DecimalString.optional(),
      market_cap_usd: DecimalString.optional(),
      fdv_usd: DecimalString.optional(),
      volume_usd: z.looseObject({ h24: DecimalString.optional() }).optional(),
      image_url: z.string().nullable().optional(),
    }),
  }),
});

const OnchainPool = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z.looseObject({
    address: z.string(),
    name: z.string(),
    pool_created_at: z.string().nullable().optional(),
    reserve_in_usd: DecimalString,
    base_token_price_usd: DecimalString.optional(),
    quote_token_price_usd: DecimalString.optional(),
    price_change_percentage: z
      .looseObject({ h1: DecimalString.optional(), h24: DecimalString.optional() })
      .optional(),
    volume_usd: z
      .looseObject({ h1: DecimalString.optional(), h24: DecimalString.optional() })
      .optional(),
    transactions: z
      .looseObject({
        h24: z.looseObject({ buys: z.number(), sells: z.number() }).optional(),
      })
      .optional(),
  }),
  relationships: z
    .looseObject({
      base_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
      quote_token: z.object({ data: z.object({ id: z.string() }) }).optional(),
      dex: z.object({ data: z.object({ id: z.string() }) }).optional(),
    })
    .optional(),
});

const OnchainPools = z.object({ data: z.array(OnchainPool) });

export type OnchainToken = z.infer<typeof OnchainToken>["data"];
export type OnchainPool = z.infer<typeof OnchainPool>;

export interface Observed<T> {
  data: T;
  provenance: Provenance;
}

/** Data source attribution required by CoinGecko's terms; render wherever their data is shown. */
export const COINGECKO_ATTRIBUTION = "Data provided by CoinGecko";

export class CoinGeckoClient {
  readonly plan: CoingeckoEnv["COINGECKO_PLAN"];
  readonly #http: HttpClient;

  constructor(env: CoingeckoEnv, overrides: Partial<HttpClientOptions> = {}) {
    const plan = PLANS[env.COINGECKO_PLAN];
    this.plan = env.COINGECKO_PLAN;
    this.#http = new HttpClient({
      service: "coingecko",
      baseUrl: plan.baseUrl,
      headers: { [plan.header]: env.COINGECKO_API_KEY },
      rateLimiter: new RateLimiter(plan.rpm),
      ...overrides,
    });
  }

  ping(signal?: AbortSignal): Promise<{ gecko_says: string }> {
    return this.#http.request({
      path: "ping",
      schema: z.object({ gecko_says: z.string() }),
      ...(signal && { signal }),
    });
  }

  async simplePrice(
    coinIds: string[],
    vsCurrencies: string[] = ["usd"],
  ): Promise<Observed<Record<string, Record<string, number>>>> {
    const fetchedAt = new Date().toISOString();
    const data = await this.#http.request({
      path: "simple/price",
      query: { ids: coinIds.join(","), vs_currencies: vsCurrencies.join(",") },
      schema: z.record(z.string(), z.record(z.string(), z.number())),
    });
    return { data, provenance: provenance("simple/price", fetchedAt) };
  }

  async onchainToken(network: string, address: string): Promise<Observed<OnchainToken>> {
    const path = `onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(address)}`;
    const fetchedAt = new Date().toISOString();
    const response = await this.#http.request({ path, schema: OnchainToken });
    return { data: response.data, provenance: provenance(path, fetchedAt) };
  }

  /** Up to 30 tokens in one call; tokens CoinGecko doesn't index are simply absent. */
  async onchainTokensMulti(
    network: string,
    addresses: string[],
  ): Promise<Observed<OnchainToken[]>> {
    const list = addresses.map(encodeURIComponent).join(",");
    const path = `onchain/networks/${encodeURIComponent(network)}/tokens/multi/${list}`;
    const fetchedAt = new Date().toISOString();
    const response = await this.#http.request({
      path,
      schema: z.object({ data: z.array(OnchainToken.shape.data) }),
    });
    return {
      data: response.data,
      provenance: provenance(`onchain/networks/${network}/tokens/multi`, fetchedAt),
    };
  }

  async onchainTokenPools(network: string, address: string): Promise<Observed<OnchainPool[]>> {
    const path = `onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(address)}/pools`;
    const fetchedAt = new Date().toISOString();
    const response = await this.#http.request({ path, schema: OnchainPools });
    return { data: response.data, provenance: provenance(path, fetchedAt) };
  }
}

function provenance(endpoint: string, fetchedAt: string): Provenance {
  return { source: "coingecko", endpoint, fetchedAt, observedAt: null, isFixture: false };
}
