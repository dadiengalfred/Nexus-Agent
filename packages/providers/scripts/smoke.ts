import { coingeckoEnvSchema, heliusEnvSchema, loadRootEnvFile, parseEnv } from "@repo/runtime";
import { CoinGeckoClient, HeliusClient } from "../src/index.ts";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Mainnet USDC has too many holders for getTokenLargestAccounts (RPC refuses), so probe JUP there.
// Devnet uses Circle's devnet USDC mint.
const LARGEST_ACCOUNTS_MINT = {
  mainnet: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  devnet: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
} as const;

loadRootEnvFile();

async function check(name: string, run: () => Promise<string>): Promise<boolean> {
  const started = Date.now();
  try {
    const detail = await run();
    console.log(`${name}: OK ${Date.now() - started}ms ${detail}`);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const body = (error as { body?: string }).body;
    console.log(`${name}: FAIL ${message}${body ? ` :: ${body.slice(0, 200)}` : ""}`);
    return false;
  }
}

/** Parses config for one provider; a missing key fails that provider only, not the whole run. */
function configure<T>(name: string, build: () => T): T | undefined {
  try {
    return build();
  } catch (error) {
    console.log(`${name}: FAIL ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

const results: boolean[] = [];

const coingecko = configure(
  "coingecko",
  () => new CoinGeckoClient(parseEnv(coingeckoEnvSchema, process.env)),
);
if (coingecko) {
  results.push(
    await check(
      `coingecko.ping (${coingecko.plan})`,
      async () => (await coingecko.ping()).gecko_says,
    ),
    await check("coingecko.simplePrice", async () => {
      const { data } = await coingecko.simplePrice(["solana"]);
      return `SOL=$${data.solana?.usd}`;
    }),
    await check("coingecko.onchainToken", async () => {
      const { data } = await coingecko.onchainToken("solana", USDC);
      return `${data.attributes.symbol} price=${data.attributes.price_usd}`;
    }),
    await check("coingecko.onchainTokenPools", async () => {
      const { data } = await coingecko.onchainTokenPools("solana", USDC);
      return `${data.length} pools, top=${data[0]?.attributes.name}`;
    }),
  );
} else {
  results.push(false);
}

const helius = configure("helius", () => new HeliusClient(parseEnv(heliusEnvSchema, process.env)));
if (helius) {
  results.push(
    await check(`helius.getHealth (${helius.cluster})`, () => helius.getHealth()),
    await check("helius.getSlot", async () => `slot=${await helius.getSlot()}`),
    await check("helius.getTokenLargestAccounts", async () => {
      const { value, context } = await helius.getTokenLargestAccounts(
        LARGEST_ACCOUNTS_MINT[helius.cluster],
      );
      return `${value.length} accounts @ slot ${context.slot}`;
    }),
  );
} else {
  results.push(false);
}

if (results.includes(false)) process.exitCode = 1;
