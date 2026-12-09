import { type CSSProperties, type FormEvent, useState } from "react";
import { roleLabel } from "../components/layout/AccountMenu.tsx";
import { Button, C, Card, Pill, Row } from "../components/ui/Shared.tsx";
import { api } from "../lib/api.ts";
import { useSession } from "../lib/session.ts";

const MIN_PASSWORD = 8;

const input: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "9px 12px",
  borderRadius: 7,
  border: `1px solid ${C.border}`,
  background: C.card2,
  color: C.text,
  fontFamily: "inherit",
  fontSize: 13,
  outline: "none",
};

function Field({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  return (
    <label style={{ display: "block", marginBottom: 12 }}>
      <span style={{ display: "block", fontSize: 12, color: C.subtle, marginBottom: 6 }}>
        {label}
      </span>
      <input
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={input}
      />
    </label>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (!current || !next) return setResult({ ok: false, text: "Fill in every field" });
    if (next.length < MIN_PASSWORD) {
      return setResult({ ok: false, text: `Use at least ${MIN_PASSWORD} characters` });
    }
    if (next !== confirm) return setResult({ ok: false, text: "New passwords don't match" });
    setBusy(true);
    setResult(null);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setResult({ ok: true, text: "Password changed" });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Could not change it" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ padding: "4px 0" }}>
      <Field
        label="Current password"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
      />
      <Field
        label={`New password (${MIN_PASSWORD}+ characters)`}
        value={next}
        onChange={setNext}
        autoComplete="new-password"
      />
      <Field
        label="Confirm new password"
        value={confirm}
        onChange={setConfirm}
        autoComplete="new-password"
      />
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <Button primary onClick={() => submit()} disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </Button>
        {result && (
          <span role="status" style={{ fontSize: 13, color: result.ok ? C.green : C.red }}>
            {result.text}
          </span>
        )}
      </div>
      {/* Lets Enter submit; the visible button above handles clicks. */}
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  );
}

export default function ProfilePage({ isMobile }: { isMobile: boolean }) {
  const session = useSession();
  if (!session) return null;
  const { user } = session;
  const full = user.role === "admin";

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "repeat(2, minmax(0,1fr))",
        gap: 16,
        alignItems: "start",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card title="Account">
          <Row label="Email" val={user.email ?? "—"} />
          <Row
            label="Access"
            val={<Pill col={full ? C.green : C.amber}>{roleLabel(user.role)}</Pill>}
          />
          <Row label="Sign-in method" val="Email and password" />
          <Row label="User ID" val={user.id} mono />
        </Card>

        <Card title="What this account can do">
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.muted, lineHeight: 1.9 }}>
            <li>View every page: risk scores, investigations, markets, holders and alerts</li>
            <li>Use Position Check and the Gap Scanner</li>
            <li style={{ color: full ? C.muted : C.faint }}>
              {full ? "Start investigations on demand" : "Start investigations (needs full access)"}
            </li>
          </ul>
        </Card>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card title="Change password">
          <ChangePassword />
        </Card>

        <Card title="Session" sub="Signed in on this browser; it renews itself while you use it.">
          <div style={{ padding: "4px 0" }}>
            <Button onClick={api.signOut}>Sign out</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
