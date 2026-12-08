import type { CoinGeckoClient } from "@repo/providers";

export interface MarketObservation {
  mint: string;
  priceUsd: string | null;
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  marketCapUsd: string | null;
  fdvUsd: string | null;
  source: string;
  endpoint: string;
  fetchedAt: string;
  isFixture: boolean;
}

/** One CoinGecko call for the whole watchlist (max 30 mints per call). */
export async function pollMarkets(
  coingecko: Pick<CoinGeckoClient, "onchainTokensMulti">,
  mints: string[],
): Promise<MarketObservation[]> {
  const observations: MarketObservation[] = [];
  for (let i = 0; i < mints.length; i += 30) {
    const { data, provenance } = await coingecko.onchainTokensMulti(
      "solana",
      mints.slice(i, i + 30),
    );
    const wanted = new Set(mints);
    for (const token of data) {
      const a = token.attributes;
      if (!wanted.has(a.address)) continue;
      observations.push({
        mint: a.address,
        priceUsd: a.price_usd,
        liquidityUsd: a.total_reserve_in_usd ?? null,
        volume24hUsd: a.volume_usd?.h24 ?? null,
        marketCapUsd: a.market_cap_usd ?? null,
        fdvUsd: a.fdv_usd ?? null,
        source: provenance.source,
        endpoint: provenance.endpoint,
        fetchedAt: provenance.fetchedAt,
        isFixture: provenance.isFixture,
      });
    }
  }
  return observations;
}
