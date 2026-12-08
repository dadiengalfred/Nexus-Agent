import { DEFAULT_SETTINGS } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { describeRiskChange, describeShock, formatAlertHtml } from "../src/alerts.ts";
import {
  type BriefInputs,
  buildBriefFacts,
  cleanIntro,
  introIsGrounded,
  renderBrief,
} from "../src/brief.ts";

describe("risk change alerts", () => {
  const cur = (score: number) => ({ runId: 9, score, insight: "Thin liquidity." });

  it("fires on a jump of 15+ points or a move into HIGH", () => {
    expect(
      describeRiskChange("JUP", { runId: 4, score: 30 }, cur(46), DEFAULT_SETTINGS),
    ).toMatchObject({
      severity: "notice",
      title: "JUP risk 30 → 46 (MEDIUM)",
    });
    expect(
      describeRiskChange("JUP", { runId: 4, score: 55 }, cur(61), DEFAULT_SETTINGS),
    ).toMatchObject({
      severity: "warning",
      title: "JUP risk 55 → 61 (HIGH)",
    });
  });

  it("stays quiet for small moves, drops and first runs", () => {
    expect(
      describeRiskChange("JUP", { runId: 4, score: 40 }, cur(50), DEFAULT_SETTINGS),
    ).toBeNull();
    expect(
      describeRiskChange("JUP", { runId: 4, score: 70 }, cur(40), DEFAULT_SETTINGS),
    ).toBeNull();
    expect(describeRiskChange("JUP", null, cur(80), DEFAULT_SETTINGS)).toBeNull();
  });

  it("uses the stored band and jump thresholds", () => {
    const strict = { bands: { mediumFrom: 20, highFrom: 45 }, alerts: { riskJumpPoints: 5 } };
    expect(describeRiskChange("JUP", { runId: 4, score: 40 }, cur(46), strict)).toMatchObject({
      severity: "warning",
      title: "JUP risk 40 → 46 (HIGH)",
    });
    expect(describeRiskChange("JUP", { runId: 4, score: 10 }, cur(16), strict)).toMatchObject({
      severity: "notice",
    });
  });
});

describe("formatAlertHtml", () => {
  it("escapes untrusted text and omits the link when no URL is set", () => {
    const html = formatAlertHtml(
      { kind: "shock", title: "<b>X</b> liquidity", body: "a & b" },
      null,
    );
    expect(html).toContain("<b>&lt;b&gt;X&lt;/b&gt; liquidity</b>");
    expect(html).toContain("a &amp; b");
    expect(html).not.toContain("href");
  });

  it("describes shocks with the queued run", () => {
    const text = describeShock(
      "BONK",
      { kind: "price_drop", changePct: -18.04, windowMinutes: 15 },
      12,
    );
    expect(text.title).toBe("BONK price -18.0% in 15 min");
    expect(text.body).toContain("Investigation #12 was queued");
  });
});

const NOW = "2026-12-08T06:00:00.000Z";
const inputs: BriefInputs = {
  date: "2026-12-08",
  runs: [
    { id: 1, symbol: "JUP", mint: "J", status: "published", riskScore: 30, createdAt: NOW },
    { id: 2, symbol: "BONK", mint: "B", status: "abstained", riskScore: 50, createdAt: NOW },
    { id: 3, symbol: "JUP", mint: "J", status: "published", riskScore: 47, createdAt: NOW },
    { id: 4, symbol: "WIF", mint: "W", status: "failed", riskScore: null, createdAt: NOW },
  ],
  observations: [
    { mint: "J", priceUsd: 0.2, liquidityUsd: 1000, fetchedAt: "2026-12-07T06:00:00Z" },
    { mint: "J", priceUsd: 0.18, liquidityUsd: 800, fetchedAt: "2026-12-08T06:00:00Z" },
    { mint: "B", priceUsd: 1, liquidityUsd: null, fetchedAt: "2026-12-07T06:00:00Z" },
    { mint: "B", priceUsd: 1.01, liquidityUsd: null, fetchedAt: "2026-12-08T06:00:00Z" },
  ],
  watchlist: [
    { mint: "J", symbol: "JUP" },
    { mint: "B", symbol: "BONK" },
  ],
  gaps: [
    {
      symbol: "JTO",
      profitableScans24h: 3,
      best: {
        buy: {
          address: "A",
          name: "p",
          dex: "orca",
          priceUsd: 1,
          reserveUsd: 1,
          tx24h: 1,
          feePct: 0.3,
        },
        sell: {
          address: "B",
          name: "p",
          dex: "orca",
          priceUsd: 1,
          reserveUsd: 1,
          tx24h: 1,
          feePct: 0.3,
        },
        grossGapPct: 2.2,
        netGapPct: 1.5,
        profitable: true,
        sizeUsd: 163.68,
        profitUsd: 1.29,
      },
    },
    { symbol: "PYTH", profitableScans24h: 0, best: null },
  ],
  alerts: [{ kind: "gap" }, { kind: "shock" }, { kind: "brief" }],
};

describe("buildBriefFacts", () => {
  it("summarises runs, risk changes, movers, gaps and alerts", () => {
    const facts = buildBriefFacts(inputs);
    expect(facts.investigations).toEqual({
      total: 4,
      published: 2,
      abstained: 1,
      failed: 1,
      inProgress: 0,
    });
    expect(facts.highestRisk).toEqual({ symbol: "BONK", score: 50, runId: 2 });
    expect(facts.riskChanges).toEqual([{ symbol: "JUP", from: 30, to: 47 }]);
    expect(facts.movers).toEqual([
      { symbol: "JUP", priceChangePct: -10, liquidityChangePct: -20 },
      { symbol: "BONK", priceChangePct: 1, liquidityChangePct: null },
    ]);
    expect(facts.widestGap).toEqual({ symbol: "JTO", grossGapPct: 2.2, profitUsd: 1.29 });
    expect(facts.tokensWithOpenGap).toBe(1);
    expect(facts.alerts).toEqual({ gap: 1, shock: 1, risk: 0 });
  });

  it("renders readable plain text", () => {
    const text = renderBrief(buildBriefFacts(inputs), "Intro line.");
    expect(text.split("\n")[0]).toBe("Intro line.");
    expect(text).toContain("• JUP: 30 → 47");
    expect(text).toContain("• JUP: price -10%, liquidity -20%");
    expect(text).toContain("Widest pool gap now: JTO 2.2% (modeled best trade $1.29)");
  });
});

describe("brief intro checks", () => {
  const facts = renderBrief(buildBriefFacts(inputs), null);

  it("accepts an intro that only uses numbers from the facts", () => {
    expect(introIsGrounded("JUP risk rose from 30 to 47 while price fell 10%.", facts)).toBe(true);
  });

  it("rejects invented numbers and predictive wording", () => {
    expect(introIsGrounded("JUP fell 12% overnight.", facts)).toBe(false);
    expect(introIsGrounded("JUP will crash after risk hit 47.", facts)).toBe(false);
  });

  it("rejects numbers written as words, which the digit check cannot verify", () => {
    expect(introIsGrounded("Twenty‑seven investigations ran.", facts)).toBe(false);
    expect(introIsGrounded("JUP led in run twenty.", facts)).toBe(false);
    expect(introIsGrounded("One run abstained.", facts)).toBe(false);
    expect(introIsGrounded("Three hundred alerts fired.", facts)).toBe(false);
    expect(introIsGrounded("Price moved a dozen times.", facts)).toBe(false);
    // Words that merely contain a number word stay allowed.
    expect(introIsGrounded("Someone noted a tenfold-free, often quiet day.", facts)).toBe(true);
  });

  it("strips inline reasoning and markdown, and rejects empty or long output", () => {
    expect(cleanIntro("<think>secret plan</think> **Quiet** day.")).toBe("Quiet day.");
    expect(cleanIntro("<think>only thoughts</think>")).toBeNull();
    expect(cleanIntro("x".repeat(500))).toBeNull();
    expect(cleanIntro(null)).toBeNull();
  });
});
