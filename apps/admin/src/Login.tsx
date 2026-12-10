import { LockKeyhole } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "./lib/api.ts";
import { C, Notice } from "./lib/ui.tsx";

const input = {
  width: "100%",
  background: C.bg,
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  padding: "10px 12px",
  outline: "none",
  color: C.text,
};

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.signIn(email.trim(), password);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed");
      setBusy(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100%",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: `radial-gradient(circle at 50% 0%, ${C.accentSoft}, transparent 55%)`,
      }}
    >
      <form
        onSubmit={submit}
        style={{
          width: "100%",
          maxWidth: 360,
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 12,
          padding: 28,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: C.accentSoft,
              color: C.accent,
              display: "grid",
              placeItems: "center",
            }}
          >
            <LockKeyhole size={18} />
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 16 }}>Admin panel</div>
            <div style={{ color: C.faint, fontSize: 12 }}>Nexus · Keel · Stratum</div>
          </div>
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          <span style={{ color: C.subtle }}>Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            style={input}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          <span style={{ color: C.subtle }}>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            style={input}
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button
          type="submit"
          disabled={busy}
          style={{
            marginTop: 4,
            background: C.accent,
            color: "#111",
            border: "none",
            borderRadius: 8,
            padding: "10px 12px",
            fontWeight: 600,
            cursor: busy ? "default" : "pointer",
            opacity: busy ? 0.7 : 1,
          }}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p style={{ color: C.faint, fontSize: 12, lineHeight: 1.5 }}>
          Same account as the Nexus dashboard. Only emails on the admin list can open this panel.
        </p>
      </form>
    </main>
  );
}
