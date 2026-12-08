import { type AgentPhase, DEFAULT_SETTINGS } from "@repo/contracts";
import type { ChatRequest, ChatResult, ToolCall } from "@repo/llm";
import type { OnchainPool, OnchainToken } from "@repo/providers";
import { describe, expect, it } from "vitest";
import type { ChainSource, MarketSource } from "../src/evidence.ts";
import {
  canonicalJson,
  type InvestigatorDeps,
  investigate,
  validateFindings,
} from "../src/investigate.ts";

const MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SOL = "So11111111111111111111111111111111111111112";
const provenance = {
  source: "coingecko" as const,
  endpoint: "test",
  fetchedAt: "2026-12-08T12:00:00.000Z",
  observedAt: null,
  isFixture: true,
};

const token: OnchainToken = {
  id: `solana_${MINT}`,
  type: "token",
  attributes: {
    address: MINT,
    name: "Jupiter",
    symbol: "JUP",
    decimals: 6,
    price_usd: "0.2",
    total_reserve_in_usd: "3000000",
    market_cap_usd: "600000000",
    volume_usd: { h24: "3000000" },
  },
};

const pool: OnchainPool = {
  id: "solana_POOL",
  type: "pool",
  attributes: {
    address: "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg",
    name: "JUP / SOL",
    reserve_in_usd: "1000000",
    price_change_percentage: { h1: "0.1", h24: "-6.5" },
    volume_usd: { h24: "800000" },
    transactions: { h24: { buys: 450, sells: 460 } },
  },
  relationships: {
    base_token: { data: { id: `solana_${MINT}` } },
    quote_token: { data: { id: `solana_${SOL}` } },
    dex: { data: { id: "meteora" } },
  },
};

function market(overrides: Partial<MarketSource> = {}): MarketSource {
  return {
    onchainToken: async () => ({ data: token, provenance }),
    onchainTokenPools: async () => ({ data: [pool], provenance }),
    ...overrides,
  };
}

const chain: ChainSource = {
  cluster: "mainnet",
  getTokenLargestAccounts: async () => ({
    context: { slot: 100 },
    value: [
      {
        address: "Acct1111111111111111111111111111111111111111",
        amount: "300",
        decimals: 6,
        uiAmountString: "0.0003",
      },
      {
        address: "Acct2222222222222222222222222222222222222222",
        amount: "100",
        decimals: 6,
        uiAmountString: "0.0001",
      },
    ],
  }),
  getTokenSupply: async () => ({ context: { slot: 100 }, value: { amount: "1000", decimals: 6 } }),
};

const call = (name: string, args: unknown, id = `call-${name}`): ToolCall => ({
  id,
  name,
  arguments: JSON.stringify(args),
});

const goodFindings = {
  insight: "JUP liquidity is thin relative to market cap; concentration is moderate.",
  observations: [{ text: "Top-10 accounts hold 40% of supply.", evidenceIds: ["ev-3"] }],
  hypotheses: [
    { mechanism: "liquidity", text: "Thin liquidity could amplify sells.", evidenceIds: ["ev-1"] },
    {
      mechanism: "ownership",
      text: "Under a 30% top-10 sell assumption the modeled impact is far larger than the baseline.",
      evidenceIds: ["ev-5"],
    },
  ],
  counterevidence: [],
  limitations: ["Token accounts are not owners."],
};

/** Scripted LLM: returns the next prepared response for each chat call. */
function scriptedLlm(script: ((req: ChatRequest) => ToolCall[])[]) {
  const requests: ChatRequest[] = [];
  return {
    requests,
    llm: {
      model: "test-model",
      chat: async (req: ChatRequest): Promise<ChatResult> => {
        requests.push(structuredClone({ ...req, signal: undefined }));
        const next = script[requests.length - 1];
        return {
          model: "test-model",
          provider: "test",
          content: null,
          toolCalls: next ? next(req) : [],
          finishReason: "tool_calls",
          usage: null,
        };
      },
    },
  };
}

function deps(overrides: Partial<InvestigatorDeps>): {
  deps: InvestigatorDeps;
  phases: AgentPhase[];
} {
  const phases: AgentPhase[] = [];
  return {
    phases,
    deps: {
      coingecko: market(),
      helius: chain,
      history: async () => [],
      llm: scriptedLlm([]).llm,
      onPhase: async (p) => {
        phases.push(p);
      },
      now: () => new Date("2026-12-08T12:00:00Z"),
      settings: { version: 1, settings: DEFAULT_SETTINGS },
      ...overrides,
    },
  };
}

const input = { mint: MINT, symbol: "JUP", trigger: "scheduled" as const, allowedMints: [MINT] };

describe("investigate", () => {
  it("publishes a validated assessment with a deterministic score and hash", async () => {
    const { llm } = scriptedLlm([() => [call("submit_assessment", goodFindings)]]);
    const { deps: d, phases } = deps({ llm });

    const outcome = await investigate(d, input);

    expect(outcome.assessment?.abstainReason ?? null).toBeNull();
    expect(outcome.status).toBe("published");
    expect(outcome.insight).toBe(goodFindings.insight);
    expect(outcome.assessment?.findings).toEqual(goodFindings);
    expect(outcome.metrics).toMatchObject({ top10SharePct: 40, topHolderSharePct: 30, slot: 100 });
    expect(outcome.assessmentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(phases).toEqual([
      "market",
      "liquidity",
      "holders",
      "scoring",
      "scenarios",
      "analysis",
      "validate",
      "publish",
    ]);
    expect(outcome.evidence.map((e) => e.kind)).toEqual([
      "market",
      "pools",
      "holders",
      "history",
      "scenarios",
    ]);
    const stress = outcome.assessment?.scenarios[0];
    expect(stress?.evidenceId).toBe("ev-5");
    expect(stress?.results.map((r) => r.alpha)).toEqual([0, 0.1, 0.3]);
    expect(stress?.results[0]?.priceImpactPct).toBe(0);
    expect(outcome.metrics?.stressImpactPct).toBe(stress?.results[2]?.priceImpactPct);
    // Raw model reasoning is never part of the stored trace.
    expect(JSON.stringify(outcome.toolTrace)).not.toContain("reasoning");
  });

  it("lets the agent inspect a permitted related mint but not re-fetch the target", async () => {
    const { llm, requests } = scriptedLlm([
      () => [
        call("inspect_market", { mint: MINT }, "a"),
        call("inspect_holders", { mint: SOL }, "b"),
      ],
      () => [
        call("submit_assessment", {
          ...goodFindings,
          observations: [{ text: "SOL checked.", evidenceIds: ["ev-6"] }],
        }),
      ],
    ]);
    const outcome = await investigate(deps({ llm }).deps, input);

    expect(outcome.status).toBe("published");
    const replies = requests[1]?.messages.filter((m) => m.role === "tool") ?? [];
    expect(replies.map((m) => JSON.parse((m as { content: string }).content))).toEqual([
      { ok: true, evidenceId: "ev-1", note: "Already collected; cite this evidence id." },
      expect.objectContaining({ ok: true, evidenceId: "ev-6" }),
    ]);
    expect(outcome.toolTrace.filter((t) => t.byAgent && t.source === "helius")).toHaveLength(1);
  });

  it("refuses mints outside the investigation scope", async () => {
    const outsider = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    const { llm, requests } = scriptedLlm([
      () => [call("inspect_holders", { mint: outsider })],
      () => [call("submit_assessment", goodFindings)],
    ]);
    await investigate(deps({ llm }).deps, input);
    const reply = requests[1]?.messages.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(reply.content)).toEqual({
      ok: false,
      error: "Mint is outside the permitted investigation scope.",
    });
  });

  it("rejects findings that cite unknown evidence, then abstains if not fixed", async () => {
    const bad = { ...goodFindings, observations: [{ text: "Invented.", evidenceIds: ["ev-99"] }] };
    const { llm } = scriptedLlm([
      () => [call("submit_assessment", bad)],
      () => [call("submit_assessment", bad)],
    ]);
    const outcome = await investigate(deps({ llm }).deps, input);

    expect(outcome.status).toBe("abstained");
    expect(outcome.riskScore).not.toBeNull();
    expect(outcome.assessment).toMatchObject({
      agentAvailable: false,
      findings: null,
      model: null,
    });
    expect(outcome.assessment?.abstainReason).toContain("failed validation twice");
  });

  it("abstains without calling the LLM when data coverage is too low", async () => {
    const { llm, requests } = scriptedLlm([]);
    const outcome = await investigate(
      deps({
        llm,
        coingecko: market({
          onchainToken: async () => ({
            data: {
              ...token,
              attributes: {
                ...token.attributes,
                total_reserve_in_usd: null,
                volume_usd: { h24: null },
              },
            },
            provenance,
          }),
          onchainTokenPools: async () => {
            throw new Error("pools down");
          },
        }),
        helius: {
          ...chain,
          getTokenLargestAccounts: async () => {
            throw new Error("Too many accounts requested");
          },
        },
      }).deps,
      input,
    );

    expect(requests).toHaveLength(0);
    expect(outcome.status).toBe("abstained");
    expect(outcome.assessment?.abstainReason).toContain("insufficient data coverage");
    expect(outcome.toolTrace.filter((t) => !t.ok).map((t) => t.tool)).toEqual([
      "coingecko.tokenPools",
      "helius.holderConcentration",
      "nexus.runScenarios",
    ]);
  });

  it("runs extra agent-requested scenarios and rejects findings that ignore them", async () => {
    const { llm, requests } = scriptedLlm([
      () => [call("run_scenarios", { alphas: [0.5] })],
      () => [call("submit_assessment", { ...goodFindings, hypotheses: [] })],
      () => [call("submit_assessment", goodFindings)],
    ]);
    const outcome = await investigate(deps({ llm }).deps, input);

    expect(outcome.status).toBe("published");
    const reply = requests[1]?.messages.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(reply.content)).toMatchObject({ ok: true, evidenceId: "ev-6" });
    const retry = requests[2]?.messages.at(-1) as { content: string };
    expect(retry.content).toContain("cite at least one scenarios evidence id");
    expect(outcome.assessment?.scenarios.map((s) => s.results.map((r) => r.alpha))).toEqual([
      [0, 0.1, 0.3],
      [0.5],
    ]);
  });

  it("fails the run when mandatory market data is unavailable", async () => {
    const outcome = await investigate(
      deps({
        coingecko: market({
          onchainToken: async () => {
            throw new Error("coingecko 503");
          },
        }),
      }).deps,
      input,
    );
    expect(outcome).toMatchObject({
      status: "failed",
      failedPhase: "market",
      error: "coingecko 503",
      riskScore: null,
    });
  });
});

describe("validateFindings", () => {
  it("rejects predictive or advisory wording", () => {
    const errors = validateFindings(
      { ...goodFindings, insight: "JUP will crash tomorrow." } as Parameters<
        typeof validateFindings
      >[0],
      new Set(["ev-1", "ev-3", "ev-5"]),
    );
    expect(errors).toEqual([
      "predictive or advisory wording is not allowed; describe conditional exposure only",
    ]);
  });
});

describe("canonicalJson", () => {
  it("is independent of key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(
      canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }),
    );
  });
});
