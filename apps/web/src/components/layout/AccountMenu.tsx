import { LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { useSession } from "../../lib/session.ts";
import { bareButton, C } from "../ui/Shared.tsx";

export const roleLabel = (role: "admin" | "viewer") =>
  role === "admin" ? "Full access" : "View-only";

export default function AccountMenu({ onOpenProfile }: { onOpenProfile: () => void }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!session) return null;
  const email = session.user.email ?? "Signed in";
  const initial = (session.user.email?.[0] ?? "?").toUpperCase();

  const item = {
    ...bareButton,
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "9px 12px",
    borderRadius: 6,
    fontSize: 13,
    color: C.muted,
  } as const;

  return (
    <div ref={rootRef} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          ...bareButton,
          width: 34,
          height: 34,
          borderRadius: "50%",
          background: C.accentSoft,
          border: `1px solid ${open ? C.accent : C.border}`,
          color: C.accent,
          fontSize: 14,
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
        }}
      >
        {initial}
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            top: 42,
            right: 0,
            zIndex: 50,
            width: 240,
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 10,
            boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
            padding: 6,
            animation: "fadein 0.15s ease",
          }}
        >
          <div style={{ padding: "8px 12px 10px", borderBottom: `1px solid ${C.border2}` }}>
            <div
              style={{
                fontSize: 13,
                color: C.text,
                fontWeight: 500,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={email}
            >
              {email}
            </div>
            <div style={{ fontSize: 12, color: C.subtle, marginTop: 2 }}>
              {roleLabel(session.user.role)}
            </div>
          </div>
          <div style={{ paddingTop: 6 }}>
            <button
              type="button"
              role="menuitem"
              style={item}
              onClick={() => {
                setOpen(false);
                onOpenProfile();
              }}
            >
              <UserRound size={16} /> Profile
            </button>
            <button type="button" role="menuitem" style={item} onClick={api.signOut}>
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
