import type { BriefFacts, GapOpportunity } from "@repo/contracts";
import type { LlmClient } from "@repo/llm";
import { UNSUPPORTED_WORDING } from "./investigate.ts";

/**
 * Morning brief: the last 24h of Nexus data as plain facts, plus an optional short LLM intro.
 * The facts are computed here, never by the model; the intro is rejected unless every number it
 * mentions already appears in the facts.
 */
export const BRIEF_PROMPT_VERSION = "brief-v1";
const INTRO_MAX_CHARS = 420;
const MIN_RISK_CHANGE = 5;

export interface BriefInputs {
  date: string;
  runs: {
    id: number;
    symbol: string;
    mint: string;
    status: string;
    riskScore: number | null;
    createdAt: string;
  }[];
  observations: {
    mint: string;
    priceUsd: number | null;
    liquidityUsd: number | null;
    fetchedAt: string;
  }[];
  watchlist: { mint: string; symbol: string }[];
  gaps: { symbol: string; best: GapOpportunity | null; profitableScans24h: number }[];
  alerts: { kind: string }[];
}

export function buildBriefFacts(input: BriefInputs): BriefFacts {
  const count = (status: string) => input.runs.filter((r) => r.status === status).length;
  const scored = input.runs.filter(
    (r): r is typeof r & { riskScore: number } => r.riskScore !== null,
  );

  const highest = scored.reduce<(typeof scored)[number] | null>(
    (best, r) => (!best || r.riskScore > best.riskScore ? r : best),
    null,
  );

  // Latest vs the one before it, per token, among scored runs (runs come newest first or not).
  const byMint = new Map<string, typeof scored>();
  for (const r of [...scored].sort((a, b) => b.id - a.id)) {
    byMint.set(r.mint, [...(byMint.get(r.mint) ?? []), r]);
  }
  const riskChanges = [...byMint.values()]
    .flatMap(([latest, previous]) =>
      latest && previous && Math.abs(latest.riskScore - previous.riskScore) >= MIN_RISK_CHANGE
        ? [{ symbol: latest.symbol, from: previous.riskScore, to: latest.riskScore }]
        : [],
    )
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))
    .slice(0, 3);

  const movers = input.watchlist
    .flatMap((w) => {
      const points = input.observations
        .filter((o) => o.mint === w.mint)
        .sort((a, b) => a.fetchedAt.localeCompare(b.fetchedAt));
      const prices = points.filter((p) => p.priceUsd !== null);
      const first = prices[0]?.priceUsd;
      const last = prices.at(-1)?.priceUsd;
      if (!first || !last || prices.length < 2) return [];
      const liq = points.filter((p) => p.liquidityUsd !== null);
      const l0 = liq[0]?.liquidityUsd;
      const l1 = liq.at(-1)?.liquidityUsd;
      return [
        {
          symbol: w.symbol,
          priceChangePct: round((last / first - 1) * 100, 1),
          liquidityChangePct: l0 && l1 && liq.length > 1 ? round((l1 / l0 - 1) * 100, 1) : null,
        },
      ];
    })
    .sort((a, b) => Math.abs(b.priceChangePct) - Math.abs(a.priceChangePct))
    .slice(0, 3);

  const widest = input.gaps.reduce<(typeof input.gaps)[number] | null>(
    (best, g) => (g.best && (!best?.best || g.best.grossGapPct > best.best.grossGapPct) ? g : best),
    null,
  );

  return {
    date: input.date,
    investigations: {
      total: input.runs.length,
      published: count("published"),
      abstained: count("abstained"),
      failed: count("failed"),
      inProgress: count("queued") + count("running"),
    },
    highestRisk: highest
      ? { symbol: highest.symbol, score: highest.riskScore, runId: highest.id }
      : null,
    riskChanges,
    movers,
    widestGap: widest?.best
      ? {
          symbol: widest.symbol,
          grossGapPct: round(widest.best.grossGapPct, 2),
          profitUsd: widest.best.profitUsd,
        }
      : null,
    tokensWithOpenGap: input.gaps.filter((g) => g.profitableScans24h > 0).length,
    alerts: {
      gap: input.alerts.filter((a) => a.kind === "gap").length,
      shock: input.alerts.filter((a) => a.kind === "shock").length,
      risk: input.alerts.filter((a) => a.kind === "risk").length,
    },
  };
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}%`;

/** Plain-text brief (newlines, bullets). Telegram and the dashboard both render it as-is. */
export function renderBrief(facts: BriefFacts, intro: string | null): string {
  const lines: string[] = [];
  if (intro) lines.push(intro, "");
  const inv = facts.investigations;
  lines.push(
    `Investigations (24h): ${inv.total} run, ${inv.published} published, ${inv.abstained} abstained, ${inv.failed} failed${
      inv.inProgress > 0 ? `, ${inv.inProgress} in progress` : ""
    }.`,
  );
  if (facts.highestRisk) {
    lines.push(
      `Highest risk: ${facts.highestRisk.symbol} ${facts.highestRisk.score}/100 (run #${facts.highestRisk.runId}).`,
    );
  }
  if (facts.riskChanges.length > 0) {
    lines.push("", "Risk changes:");
    for (const c of facts.riskChanges) lines.push(`• ${c.symbol}: ${c.from} → ${c.to}`);
  }
  if (facts.movers.length > 0) {
    lines.push("", "Biggest price moves (24h):");
    for (const m of facts.movers) {
      const liq =
        m.liquidityChangePct === null ? "" : `, liquidity ${signed(m.liquidityChangePct)}`;
      lines.push(`• ${m.symbol}: price ${signed(m.priceChangePct)}${liq}`);
    }
  }
  lines.push("");
  lines.push(
    facts.widestGap
      ? `Widest pool gap now: ${facts.widestGap.symbol} ${facts.widestGap.grossGapPct}% (modeled best trade $${facts.widestGap.profitUsd}). ${facts.tokensWithOpenGap} tokens had a gap above fees at some point.`
      : "No pool gaps measured yet.",
  );
  const a = facts.alerts;
  lines.push(`Alerts (24h): ${a.gap} gap, ${a.shock} shock, ${a.risk} risk.`);
  return lines.join("\n");
}

/**
 * Asks the model for a 2-3 sentence intro. Returns null (brief still ships without it) on any
 * failure, predictive wording, or a number that isn't in the facts.
 */
export async function writeBriefIntro(
  llm: Pick<LlmClient, "chat">,
  facts: BriefFacts,
  signal?: AbortSignal,
): Promise<{ intro: string; model: string } | null> {
  const factsText = renderBrief(facts, null);
  let content: string | null;
  let model: string;
  try {
    const result = await llm.chat({
      messages: [
        {
          role: "system",
          content: [
            "You write the opening of a daily Solana token risk brief.",
            "Write 2 or 3 plain sentences that summarise the most important facts below.",
            "Use only numbers that appear in the facts, written as digits exactly as they appear there,",
            "never spelled out as words. No predictions, no advice to buy or sell,",
            "no hype. No markdown, no lists, no headings. Under 60 words.",
          ].join(" "),
        },
        { role: "user", content: factsText },
      ],
      temperature: 0.2,
      // Reasoning models spend most of the budget thinking before the short answer (measured
      // ~1.3k tokens on nemotron); too small a limit returns empty content.
      maxTokens: 3000,
      ...(signal && { signal }),
    });
    content = result.content;
    model = result.model;
  } catch {
    return null;
  }
  const intro = cleanIntro(content);
  return intro && introIsGrounded(intro, factsText) ? { intro, model } : null;
}

export function cleanIntro(content: string | null): string | null {
  if (!content) return null;
  // Some models inline their reasoning; it is never stored or shown.
  const text = content
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_#`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 0 && text.length <= INTRO_MAX_CHARS ? text : null;
}

export function introIsGrounded(intro: string, factsText: string): boolean {
  if (UNSUPPORTED_WORDING.test(intro)) return false;
  // A spelled-out number can't be matched against the facts, so it is never trusted.
  if (NUMBER_WORDS.test(intro)) return false;
  const numbers = (s: string) => new Set(s.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) ?? []);
  const allowed = numbers(factsText);
  return [...numbers(intro)].every((n) => allowed.has(n));
}

const NUMBER_WORDS =
  /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|dozen|dozens|half|quarter|double|triple|twice|thrice)\b/i;

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
