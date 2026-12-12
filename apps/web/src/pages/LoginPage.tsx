import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Loader, Lock, Mail } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { hrefOf, navigate, replaceUrl } from "../lib/route.ts";
import "./login.css";

type Mode = "signin" | "signup";
type Step = "email" | "password" | "confirm";

const EMAIL = /^\S+@\S+\.\S+$/;

// Shared read-only account for hackathon judges. Public on purpose: it is also in the README.
const DEMO_EMAIL = import.meta.env.VITE_DEMO_EMAIL;
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD;

function BlurFade({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ y: 6, opacity: 0, filter: "blur(6px)" }}
      animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, filter: "blur(4px)" }}
      transition={{ delay: 0.04 + delay, duration: 0.4, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

/** Round glass button that slides in at the end of an input once the input is usable. */
function InputAction({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className="nx-login-action"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 40, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease: "easeInOut" }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function GlassIconButton({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="glass-button-wrap">
      <button type="submit" aria-label={label} disabled={disabled} className="glass-button">
        <span className="glass-button-text">{children}</span>
      </button>
      <div className="glass-button-shadow" />
    </div>
  );
}

function Background() {
  return (
    <svg
      className="nx-login-bg"
      viewBox="0 0 800 600"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="nx-grad1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#d4a72c" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="nx-grad2" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#c2410c" stopOpacity="0.55" />
          <stop offset="50%" stopColor="#7c2d12" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#f97316" stopOpacity="0.3" />
        </linearGradient>
        <radialGradient id="nx-grad3" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#f0524f" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#58a6ff" stopOpacity="0.15" />
        </radialGradient>
        <filter id="nx-blur1" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="35" />
        </filter>
        <filter id="nx-blur2" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="25" />
        </filter>
        <filter id="nx-blur3" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="45" />
        </filter>
      </defs>
      <g className="nx-float1">
        <ellipse
          cx="200"
          cy="500"
          rx="250"
          ry="180"
          fill="url(#nx-grad1)"
          filter="url(#nx-blur1)"
          transform="rotate(-30 200 500)"
        />
        <rect
          x="500"
          y="100"
          width="300"
          height="250"
          rx="80"
          fill="url(#nx-grad2)"
          filter="url(#nx-blur2)"
          transform="rotate(15 650 225)"
        />
      </g>
      <g className="nx-float2">
        <circle cx="650" cy="450" r="150" fill="url(#nx-grad3)" filter="url(#nx-blur3)" />
        <ellipse
          cx="50"
          cy="150"
          rx="180"
          ry="120"
          fill="#f97316"
          opacity="0.22"
          filter="url(#nx-blur2)"
        />
      </g>
    </svg>
  );
}

const MIN_NEW_PASSWORD = 8;

const TITLES: Record<Mode, Record<Step, [string, (email: string) => string]>> = {
  signin: {
    email: ["Welcome back", () => "Sign in to the autonomous Solana risk agent."],
    password: ["Enter your password", (email) => `Signing in as ${email}`],
    confirm: ["", () => ""],
  },
  signup: {
    email: ["Create your account", () => "Start watching Solana token risk in minutes."],
    password: ["Choose a password", () => `At least ${MIN_NEW_PASSWORD} characters.`],
    confirm: ["One last step", () => "Confirm your password to continue."],
  },
};

function FloatingLabel({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          className="nx-login-label"
          aria-hidden="true"
          initial={{ y: -10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          {children}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function PasswordField({
  value,
  onChange,
  label,
  autoComplete,
  canSubmit,
  submitLabel,
  busy,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  autoComplete: string;
  canSubmit: boolean;
  submitLabel: string;
  busy: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Focus once the entrance animation has settled, or the focus ring jumps mid-transition.
    const timer = setTimeout(() => inputRef.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="nx-login-field">
      <FloatingLabel show={value.length > 0}>{label}</FloatingLabel>
      <div className="glass-input-wrap">
        <div className="glass-input">
          <span className="glass-input-text-area" />
          <span className="nx-login-icon">
            {value.length > 0 ? (
              <button
                type="button"
                className="nx-login-reveal"
                aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
                onClick={() => setVisible((v) => !v)}
              >
                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            ) : (
              <Lock size={20} />
            )}
          </span>
          <input
            ref={inputRef}
            type={visible ? "text" : "password"}
            autoComplete={autoComplete}
            aria-label={label}
            placeholder={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={busy}
          />
          <InputAction show={canSubmit}>
            <GlassIconButton label={submitLabel} disabled={busy}>
              {busy ? <Loader size={20} className="nx-spin" /> : <ArrowRight size={20} />}
            </GlassIconButton>
          </InputAction>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage({ initialMode = "signin" }: { initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailValid = EMAIL.test(email.trim());
  const passwordReady =
    mode === "signup" ? password.length >= MIN_NEW_PASSWORD : password.length > 0;

  async function finish(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      // On success the session store swaps this page for the dashboard.
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (step === "email") {
      if (emailValid) setStep("password");
    } else if (step === "password") {
      if (!passwordReady) return;
      if (mode === "signup") setStep("confirm");
      else await finish(() => api.signIn(email.trim(), password));
    } else if (confirm.length > 0) {
      if (confirm !== password) setError("Passwords don't match");
      else await finish(() => api.signUp(email.trim(), password));
    }
  }

  function back() {
    setError(null);
    if (step === "confirm") {
      setConfirm("");
      setStep("password");
    } else {
      setPassword("");
      setStep("email");
    }
  }

  function switchMode() {
    const next = mode === "signin" ? "signup" : "signin";
    replaceUrl(next === "signup" ? "signup" : "login");
    setMode(next);
    setStep("email");
    setPassword("");
    setConfirm("");
    setError(null);
  }

  const [title, subtitle] = TITLES[mode][step];

  return (
    <MotionConfig reducedMotion="user">
      <div className="nx-login">
        <Background />

        <a
          className="nx-login-brand"
          href={hrefOf("landing")}
          onClick={(e) => {
            e.preventDefault();
            navigate("landing");
          }}
        >
          <div className="nx-login-logo">N</div>
          <span>Nexus</span>
        </a>

        <main className="nx-login-main">
          <AnimatePresence mode="wait">
            <motion.div key={`${mode}-${step}`} className="nx-login-title" exit={{ opacity: 0 }}>
              <BlurFade delay={step === "email" ? 0.15 : 0}>
                <h1>{title}</h1>
              </BlurFade>
              <BlurFade delay={step === "email" ? 0.3 : 0.15}>
                <p>{subtitle(email.trim())}</p>
              </BlurFade>
            </motion.div>
          </AnimatePresence>

          <form className="nx-login-form" onSubmit={submit} noValidate>
            {step !== "confirm" && (
              <BlurFade delay={0.45} className="nx-login-field">
                <FloatingLabel show={step === "password"}>Email</FloatingLabel>
                <div className="glass-input-wrap">
                  <div className="glass-input">
                    <span className="glass-input-text-area" />
                    <span className="nx-login-icon">
                      <Mail size={20} />
                    </span>
                    <input
                      type="email"
                      name="email"
                      autoComplete={mode === "signup" ? "email" : "username"}
                      aria-label="Email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={busy}
                    />
                    <InputAction show={step === "email" && emailValid}>
                      <GlassIconButton label="Continue">
                        <ArrowRight size={20} />
                      </GlassIconButton>
                    </InputAction>
                  </div>
                </div>
              </BlurFade>
            )}

            <AnimatePresence mode="wait">
              {step === "password" && (
                <BlurFade key="password">
                  <PasswordField
                    value={password}
                    onChange={setPassword}
                    label="Password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    canSubmit={passwordReady}
                    submitLabel={mode === "signup" ? "Continue" : "Sign in"}
                    busy={busy}
                  />
                </BlurFade>
              )}
              {step === "confirm" && (
                <BlurFade key="confirm">
                  <PasswordField
                    value={confirm}
                    onChange={setConfirm}
                    label="Confirm password"
                    autoComplete="new-password"
                    canSubmit={confirm.length > 0}
                    submitLabel="Create account"
                    busy={busy}
                  />
                </BlurFade>
              )}
            </AnimatePresence>

            {(error || step !== "email") && (
              <div>
                <AnimatePresence>
                  {error && (
                    <motion.div
                      role="alert"
                      className="nx-login-error"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                    >
                      <AlertCircle size={16} />
                      <span>{error}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
                {step !== "email" && (
                  <button type="button" className="nx-login-back" onClick={back} disabled={busy}>
                    <ArrowLeft size={16} /> Go back
                  </button>
                )}
              </div>
            )}
          </form>

          {mode === "signin" && step === "email" && DEMO_EMAIL && DEMO_PASSWORD && (
            <BlurFade delay={0.55}>
              <button
                type="button"
                className="nx-login-demo"
                disabled={busy}
                onClick={() => finish(() => api.signIn(DEMO_EMAIL, DEMO_PASSWORD))}
              >
                {busy ? <Loader size={16} className="nx-spin" /> : <ArrowRight size={16} />}
                Judging? Sign in with the judge account
              </button>
            </BlurFade>
          )}

          <BlurFade delay={0.6}>
            <p className="nx-login-note">
              {mode === "signin" ? "No account yet? " : "Already have an account? "}
              <button
                type="button"
                className="nx-login-switch"
                onClick={switchMode}
                disabled={busy}
              >
                {mode === "signin" ? "Create account" : "Sign in"}
              </button>
            </p>
          </BlurFade>
        </main>
      </div>
    </MotionConfig>
  );
}
