import { MotionConfig, motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  BellRing,
  Check,
  Clock,
  Eye,
  FileCheck2,
  Fingerprint,
  Gauge,
  Layers,
  Minus,
  Radar,
  Scale,
  Search,
  ShieldCheck,
  Siren,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { hrefOf, navigate, type Route } from "../../lib/route.ts";
import { useSession } from "../../lib/session.ts";
import "./landing.css";

/* Every number on this page comes from a real published investigation (JUP, run #68, 9 Dec 2026,
   Solana mainnet) or from the agent's configuration. Nothing is invented for the pitch. */
const CASE = {
  token: "JUP",
  run: 68,
  score: 49,
  top10: "64.7%",
  liqToCap: "0.49%",
  tenPctMove: "$87K",
  sellShare: "61.3%",
  trades: "906",
};

const COMPONENTS = [
  { label: "Top-10 account share", value: "64.7% of supply", points: 22.4, max: 30 },
  { label: "DEX liquidity / market cap", value: "0.49%", points: 18.1, max: 25 },
  { label: "Sell share of 24h trades", value: "61.3%", points: 6.8, max: 15 },
  { label: "24h price change", value: "−1.90%", points: 1.5, max: 20 },
  { label: "24h volume / liquidity", value: "0.78×", points: 0, max: 10 },
];

function Link({ to, className, children }: { to: Route; className?: string; children: ReactNode }) {
  return (
    <a
      href={hrefOf(to)}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

function Reveal({
  children,
  delay = 0,
  className,
  onLoad = false,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  /** Animate on page load rather than on scroll; for content above the fold. */
  onLoad?: boolean;
}) {
  const shown = { opacity: 1, y: 0, filter: "blur(0px)" };
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18, filter: "blur(6px)" }}
      {...(onLoad ? { animate: shown } : { whileInView: shown })}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.55, delay, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

function SectionHead({
  eyebrow,
  title,
  lead,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <Reveal className="lp-head">
      <span className="lp-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {lead && <p>{lead}</p>}
    </Reveal>
  );
}

function Nav() {
  const session = useSession();
  return (
    <header className="lp-nav">
      <div className="lp-nav-inner">
        <Link to="landing" className="lp-brand">
          <span className="lp-logo">N</span>
          Nexus
        </Link>
        <nav className="lp-nav-links" aria-label="Sections">
          <a href="#problem">Problem</a>
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#trust">Trust</a>
        </nav>
        <div className="lp-nav-cta">
          {session ? (
            <Link to="app" className="lp-btn lp-btn-primary lp-btn-sm">
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="login" className="lp-nav-signin">
                Sign in
              </Link>
              <Link to="signup" className="lp-btn lp-btn-primary lp-btn-sm">
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const session = useSession();
  return (
    <section className="lp-hero" id="top">
      <div className="lp-hero-glow" aria-hidden="true" />
      <Reveal onLoad delay={0.08}>
        <h1>
          Price alerts tell you what moved.
          <br />
          <span className="lp-grad">Nexus tells you what it means.</span>
        </h1>
      </Reveal>
      <Reveal onLoad delay={0.16}>
        <p className="lp-hero-lead">
          An autonomous AI agent that investigates Solana tokens with live CoinGecko and Helius
          data, stress-tests what happens if the biggest holders sell, and publishes an
          evidence-backed risk score. On its own, around the clock.
        </p>
      </Reveal>
      <Reveal onLoad delay={0.24} className="lp-hero-cta">
        <Link to={session ? "app" : "signup"} className="lp-btn lp-btn-primary">
          {session ? "Open the dashboard" : "Start watching for free"}
          <ArrowRight size={16} />
        </Link>
        <a href="#how" className="lp-btn lp-btn-ghost">
          See how it works
        </a>
      </Reveal>

      <motion.div
        className="lp-shot"
        initial={{ opacity: 0, y: 40, rotateX: 12 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.9, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="lp-shot-bar" aria-hidden="true">
          <span />
          <span />
          <span />
          <em>nexus · overview</em>
        </div>
        <img
          src="/landing/dashboard.jpg"
          alt="The Nexus dashboard: a watchlist of eight Solana tokens ranked by risk score, recent investigations, alerts and the morning brief"
          width={2880}
          height={1800}
        />
      </motion.div>
    </section>
  );
}

function Sources() {
  const names = ["CoinGecko Pro", "Helius", "Solana mainnet", "Supabase", "OpenAI", "NVIDIA NIM"];
  return (
    <section className="lp-sources" aria-label="Built on">
      <p>Built on live data and infrastructure from</p>
      <div className="lp-sources-row">
        {names.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
    </section>
  );
}

function Problem() {
  const items = [
    {
      icon: <Siren size={20} />,
      title: "Alerts stop at the what",
      body: "A bot says a token fell 15%. It can't say whether the supply sits in ten wallets or whether the pools could absorb a real sell-off.",
    },
    {
      icon: <Eye size={20} />,
      title: "Fragility hides in plain sight",
      body: (
        <>
          {CASE.token} looked calm on the day: price down 1.9%. Underneath, {CASE.top10} of supply
          sat in ten accounts and DEX liquidity was {CASE.liqToCap} of market cap. About{" "}
          {CASE.tenPctMove} of selling would move the price 10%.
        </>
      ),
    },
    {
      icon: <Clock size={20} />,
      title: "By hand, it takes hours",
      body: "Pull market data, read every pool, inspect holders on-chain, model a sell-off, write it up. Per token, every time it moves. Nobody keeps that up.",
    },
  ];
  return (
    <section className="lp-section" id="problem">
      <SectionHead
        eyebrow="The problem"
        title="Alerts are cheap. Understanding is expensive."
        lead="Traders and risk teams drown in price notifications. What they need is the part that takes an analyst: is this token structurally fragile, and why?"
      />
      <div className="lp-grid-3">
        {items.map((it, i) => (
          <Reveal key={it.title} delay={i * 0.08} className="lp-card lp-problem">
            <span className="lp-icon lp-icon-red">{it.icon}</span>
            <h3>{it.title}</h3>
            <p>{it.body}</p>
          </Reveal>
        ))}
      </div>
      <Reveal>
        <p className="lp-footnote">
          Figures from Nexus investigation #{CASE.run} of {CASE.token}, 9 Dec 2026. Top accounts can
          be pools, exchanges or vesting contracts; Nexus says so in its findings.
        </p>
      </Reveal>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: <Radar size={20} />,
      title: "Watch",
      body: "Polls CoinGecko for every token on the watchlist. A shock detector flags sharp price or liquidity drops and queues an investigation at once; otherwise tokens rotate every 10 minutes.",
      chips: ["shock detector", "rotation"],
    },
    {
      icon: <Search size={20} />,
      title: "Investigate",
      body: "An LLM agent gathers evidence with read-only tools: market data and DEX pools from CoinGecko, top holders on-chain from Helius. Every fetch is logged with its source and time.",
      chips: ["inspect_market", "inspect_pools", "inspect_holders"],
    },
    {
      icon: <Activity size={20} />,
      title: "Stress-test",
      body: "A deterministic model asks what happens if the top-10 accounts sell 10% or 30% into the pools, against a no-sale baseline. Assumptions are printed with every result.",
      chips: ["run_scenarios"],
    },
    {
      icon: <FileCheck2 size={20} />,
      title: "Publish",
      body: "Fixed rules compute a 0–100 risk score. The agent explains it, citing evidence for every claim, or abstains when data is thin. Each assessment is hashed and alerts go out.",
      chips: ["submit_assessment", "SHA-256"],
    },
  ];
  return (
    <section className="lp-section" id="how">
      <SectionHead
        eyebrow="How Nexus works"
        title="From market signal to published assessment. No prompt needed."
        lead="Nexus is not a chatbot you have to ask. It runs a fixed investigation loop on its own, with tools it can only read from."
      />
      <div className="lp-steps">
        {steps.map((s, i) => (
          <Reveal key={s.title} delay={i * 0.08} className="lp-card lp-step">
            <div className="lp-step-top">
              <span className="lp-icon">{s.icon}</span>
              <span className="lp-step-num">0{i + 1}</span>
            </div>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
            <div className="lp-chips">
              {s.chips.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function ScoreCard() {
  return (
    <div className="lp-score">
      <div className="lp-score-head">
        <div>
          <span className="lp-muted">
            {CASE.token} · run #{CASE.run}
          </span>
          <div className="lp-score-num">
            {CASE.score}
            <small>/100</small>
          </div>
        </div>
        <span className="lp-pill lp-pill-amber">Medium</span>
      </div>
      <div className="lp-score-rows">
        {COMPONENTS.map((c) => (
          <div key={c.label} className="lp-score-row">
            <div className="lp-score-label">
              <span>{c.label}</span>
              <span className="lp-muted">
                {c.value} · {c.points}/{c.max}
              </span>
            </div>
            <div className="lp-bar">
              <motion.span
                initial={{ width: 0 }}
                whileInView={{ width: `${(c.points / c.max) * 100}%` }}
                viewport={{ once: true }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Features() {
  return (
    <section className="lp-section" id="features">
      <SectionHead
        eyebrow="What's inside"
        title="One agent. Every angle on token risk."
        lead="Everything below is live in the dashboard today, running against Solana mainnet."
      />
      <div className="lp-bento">
        <Reveal className="lp-card lp-bento-score">
          <span className="lp-icon">
            <Gauge size={20} />
          </span>
          <h3>A risk score the AI can't fudge</h3>
          <p>
            Five measured components, weighted by fixed rules into a 0–100 score with a data
            coverage figure. The model explains the number; it never sets it.
          </p>
          <ScoreCard />
        </Reveal>

        <Reveal delay={0.08} className="lp-card lp-bento-shot">
          <span className="lp-icon">
            <FileCheck2 size={20} />
          </span>
          <h3>Every finding shows its work</h3>
          <p>
            Run details, the score breakdown, stress results and the model that answered, in one
            panel.
          </p>
          <div className="lp-mini-shot">
            <img
              src="/landing/investigation.jpg"
              alt={`Nexus investigation #${CASE.run} of ${CASE.token}: insight, risk score 49, run details, risk model breakdown and stress scenarios`}
              loading="lazy"
              width={1110}
              height={1560}
            />
          </div>
        </Reveal>

        <Reveal className="lp-card">
          <span className="lp-icon">
            <Activity size={20} />
          </span>
          <h3>Stress scenarios</h3>
          <p>
            What if the top-10 accounts sell? Modeled against a no-sale baseline, clearly labeled as
            conditional, never as a prediction.
          </p>
          <div className="lp-stat">
            <strong>{CASE.tenPctMove}</strong>
            <span>of selling moves {CASE.token} 10% in the model</span>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="lp-card">
          <span className="lp-icon">
            <Siren size={20} />
          </span>
          <h3>Shock detector</h3>
          <p>
            Sharp price or liquidity drops inside a rolling window trigger an investigation
            immediately, once per window, without anyone pressing a button.
          </p>
        </Reveal>

        <Reveal delay={0.16} className="lp-card">
          <span className="lp-icon">
            <ArrowRightLeft size={20} />
          </span>
          <h3>Cross-pool gap scanner</h3>
          <p>
            Finds the same token priced differently across DEX pools, after both pools' fees, so
            only gaps worth acting on surface.
          </p>
        </Reveal>

        <Reveal className="lp-card">
          <span className="lp-icon">
            <Wallet size={20} />
          </span>
          <h3>Position Check</h3>
          <p>
            Enter a size and see what it costs to get in and out at today's liquidity, next to the
            latest stress result.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="lp-card">
          <span className="lp-icon">
            <Users size={20} />
          </span>
          <h3>Holders, on-chain</h3>
          <p>
            Top token accounts read straight from Solana through Helius, with every token ranked by
            how concentrated its supply is.
          </p>
        </Reveal>

        <Reveal className="lp-card lp-bento-wide">
          <div>
            <span className="lp-icon">
              <BellRing size={20} />
            </span>
            <h3>Alerts and a morning brief</h3>
            <p>
              Telegram alerts for price gaps, shocks and risk jumps, plus a daily brief of what
              changed overnight.
            </p>
          </div>
          <ul className="lp-alerts" aria-label="Alerts Nexus sent">
            {[
              ["gap", "JUP gap 2.36% between orca and zerofi"],
              ["gap", "POPCAT gap 2.00% between raydium and orca"],
              ["brief", "Morning brief · every day at 06:00 UTC"],
            ].map(([kind, text]) => (
              <li key={text}>
                <span className={`lp-dot lp-dot-${kind}`} aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

function Trust() {
  const items = [
    {
      icon: <Scale size={18} />,
      title: "The model never sets the score",
      body: "Fixed rules compute the published score. The LLM's output has no field for it; the model can only explain the number.",
    },
    {
      icon: <Layers size={18} />,
      title: "Every claim cites evidence",
      body: "Findings reference evidence IDs for the exact data fetched. A validator rejects any finding that cites evidence the agent never collected.",
    },
    {
      icon: <Minus size={18} />,
      title: "Abstains instead of guessing",
      body: "When data is missing or thin, Nexus publishes an explicit abstention rather than a confident-sounding guess.",
    },
    {
      icon: <Fingerprint size={18} />,
      title: "Tamper-evident records",
      body: "Each assessment is hashed with SHA-256 over canonical JSON, so any later edit is detectable.",
    },
    {
      icon: <ShieldCheck size={18} />,
      title: "Read-only by design",
      body: "No wallet, no keys, no trades. Token names and metadata are treated as untrusted text, never as instructions.",
    },
    {
      icon: <Sparkles size={18} />,
      title: "Keeps running when a model fails",
      body: "A primary model with an automatic fallback to a second provider, so investigations don't stop.",
    },
  ];
  return (
    <section className="lp-section" id="trust">
      <SectionHead
        eyebrow="Built to be checked"
        title="An AI agent you can audit."
        lead="Financial analysis from an LLM is only useful if you can verify it. Nexus is built so that every output can be traced back to data."
      />
      <div className="lp-grid-3 lp-trust">
        {items.map((it, i) => (
          <Reveal key={it.title} delay={(i % 3) * 0.08} className="lp-trust-item">
            <span className="lp-icon lp-icon-sm">{it.icon}</span>
            <div>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

type Mark = "yes" | "no" | "partly";

function MarkCell({ mark }: { mark: Mark }) {
  if (mark === "yes") {
    return (
      <span className="lp-mark lp-mark-yes" title="Yes">
        <Check size={16} />
      </span>
    );
  }
  if (mark === "no") {
    return (
      <span className="lp-mark lp-mark-no" title="No">
        <X size={16} />
      </span>
    );
  }
  return <span className="lp-mark lp-mark-partly">Partly</span>;
}

function Compare() {
  const rows: { label: string; bot: Mark; chat: Mark; nexus: Mark }[] = [
    { label: "Runs without being asked", bot: "yes", chat: "no", nexus: "yes" },
    { label: "Explains why a token is fragile", bot: "no", chat: "partly", nexus: "yes" },
    { label: "Reads holders on-chain", bot: "no", chat: "no", nexus: "yes" },
    { label: "Models what a sell-off would do", bot: "no", chat: "no", nexus: "yes" },
    { label: "Every claim cites its data", bot: "no", chat: "no", nexus: "yes" },
    { label: "A score you can reproduce", bot: "no", chat: "no", nexus: "yes" },
  ];
  return (
    <section className="lp-section">
      <SectionHead eyebrow="Why Nexus" title="Not another alert bot. Not another chatbot." />
      <Reveal className="lp-card lp-compare">
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="lp-sr">Capability</span>
              </th>
              <th scope="col">Price alert bot</th>
              <th scope="col">General AI chatbot</th>
              <th scope="col" className="lp-compare-us">
                Nexus
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>
                  <MarkCell mark={r.bot} />
                </td>
                <td>
                  <MarkCell mark={r.chat} />
                </td>
                <td className="lp-compare-us">
                  <MarkCell mark={r.nexus} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Reveal>
    </section>
  );
}

function FinalCta() {
  const session = useSession();
  return (
    <section className="lp-section">
      <Reveal className="lp-final">
        <div className="lp-final-glow" aria-hidden="true" />
        <span className="lp-eyebrow">See it work</span>
        <h2>Watch the next investigation land.</h2>
        <p>
          Create an account and open the live dashboard. Nexus is already investigating; you'll see
          its next assessment within minutes.
        </p>
        <div className="lp-hero-cta">
          <Link to={session ? "app" : "signup"} className="lp-btn lp-btn-primary">
            {session ? "Open the dashboard" : "Create an account"}
            <ArrowRight size={16} />
          </Link>
          {!session && (
            <Link to="login" className="lp-btn lp-btn-ghost">
              Sign in
            </Link>
          )}
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-footer-inner">
        <div>
          <Link to="landing" className="lp-brand">
            <span className="lp-logo">N</span>
            Nexus
          </Link>
          <p>Autonomous risk agent for Solana tokens.</p>
        </div>
        <div className="lp-footer-links">
          <Link to="app">Dashboard</Link>
          <Link to="login">Sign in</Link>
          <Link to="signup">Create account</Link>
        </div>
      </div>
      <p className="lp-footer-note">
        Data provided by{" "}
        <a
          className="lp-underline"
          href="https://www.coingecko.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          CoinGecko
        </a>{" "}
        · On-chain data provided by{" "}
        <a
          className="lp-underline"
          href="https://www.geckoterminal.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          GeckoTerminal
        </a>{" "}
        · holders from Helius. Observed data and conditional models, not financial advice.
      </p>
    </footer>
  );
}

export default function LandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="lp">
        <Nav />
        <main>
          <Hero />
          <Sources />
          <Problem />
          <HowItWorks />
          <Features />
          <Trust />
          <Compare />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
