import type { AdminOverview, AdminProduct } from "@repo/contracts";
import { Database, LayoutDashboard, LogOut, Menu, Users, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "./lib/api.ts";
import { href, type Route, useRoute } from "./lib/route.ts";
import { useSession } from "./lib/session.ts";
import { C } from "./lib/ui.tsx";
import { useLoad } from "./lib/useLoad.ts";
import OverviewPage from "./pages/OverviewPage.tsx";
import TablePage from "./pages/TablePage.tsx";
import UsersPage from "./pages/UsersPage.tsx";

const PRODUCTS: { id: AdminProduct; label: string }[] = [
  { id: "nexus", label: "Nexus" },
  { id: "keel", label: "Keel" },
  { id: "stratum", label: "Stratum" },
];

function useNarrow(): boolean {
  const query = "(max-width: 860px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setNarrow(list.matches);
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, []);
  return narrow;
}

export default function Shell() {
  const route = useRoute();
  const session = useSession();
  const narrow = useNarrow();
  const [menuOpen, setMenuOpen] = useState(false);
  // The sidebar lists tables with their row counts, so it shares the overview request.
  const overview = useLoad("overview", api.overview);

  // biome-ignore lint/correctness/useExhaustiveDependencies: close the drawer on every navigation.
  useEffect(() => setMenuOpen(false), [route]);

  const sidebar = (
    <Sidebar
      route={route}
      overview={overview.data}
      email={session?.user.email ?? null}
      onClose={narrow ? () => setMenuOpen(false) : null}
    />
  );

  return (
    <div style={{ display: "flex", height: "100%" }}>
      {!narrow && sidebar}
      {narrow && menuOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex" }}>
          {sidebar}
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
            style={{ flex: 1, background: "rgba(0,0,0,0.55)", border: "none" }}
          />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {narrow && (
          <header
            style={{
              height: 52,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "0 14px",
              borderBottom: `1px solid ${C.border}`,
              background: C.side,
            }}
          >
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
              style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}
            >
              <Menu size={20} />
            </button>
            <span style={{ fontWeight: 600 }}>Admin</span>
          </header>
        )}
        <main style={{ flex: 1, overflow: "auto", padding: narrow ? 16 : 28 }}>
          {route.page === "overview" && <OverviewPage overview={overview} />}
          {route.page === "users" && <UsersPage />}
          {route.page === "table" && <TablePage key={route.table} table={route.table} />}
        </main>
      </div>
    </div>
  );
}

function Sidebar({
  route,
  overview,
  email,
  onClose,
}: {
  route: Route;
  overview: AdminOverview | null;
  email: string | null;
  onClose: (() => void) | null;
}) {
  return (
    <aside
      style={{
        width: 240,
        flexShrink: 0,
        background: C.side,
        borderRight: `1px solid ${C.border}`,
        display: "flex",
        flexDirection: "column",
        height: "100%",
      }}
    >
      <div
        style={{
          height: 56,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 16px",
          borderBottom: `1px solid ${C.border2}`,
        }}
      >
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 7,
            background: C.accentSoft,
            color: C.accent,
            display: "grid",
            placeItems: "center",
          }}
        >
          <Database size={15} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Admin</div>
          <div style={{ color: C.faint, fontSize: 11 }}>Internal · read-only</div>
        </div>
        {onClose && (
          <button
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            style={{ background: "none", border: "none", color: C.subtle, cursor: "pointer" }}
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav style={{ flex: 1, overflowY: "auto", padding: "12px 10px" }}>
        <NavLink
          to={{ page: "overview" }}
          active={route.page === "overview"}
          icon={<LayoutDashboard size={15} />}
        >
          Overview
        </NavLink>
        <NavLink
          to={{ page: "users" }}
          active={route.page === "users"}
          icon={<Users size={15} />}
          count={overview?.users}
        >
          Users
        </NavLink>
        {PRODUCTS.map((product) => (
          <div key={product.id} style={{ marginTop: 18 }}>
            <div
              style={{
                fontSize: 11,
                letterSpacing: 0.6,
                textTransform: "uppercase",
                color: C.faint,
                padding: "0 10px 6px",
              }}
            >
              {product.label}
            </div>
            {(overview?.tables ?? [])
              .filter((table) => table.product === product.id)
              .map((table) => (
                <NavLink
                  key={table.name}
                  to={{ page: "table", table: table.name }}
                  active={route.page === "table" && route.table === table.name}
                  count={table.rows}
                >
                  {table.label}
                </NavLink>
              ))}
          </div>
        ))}
      </nav>

      <div
        style={{
          borderTop: `1px solid ${C.border2}`,
          padding: 12,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <div
          title={email ?? undefined}
          style={{
            flex: 1,
            minWidth: 0,
            color: C.subtle,
            fontSize: 12,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {email ?? "Signed in"}
        </div>
        <button
          type="button"
          onClick={api.signOut}
          title="Sign out"
          aria-label="Sign out"
          style={{ background: "none", border: "none", color: C.subtle, cursor: "pointer" }}
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );
}

function NavLink({
  to,
  active,
  icon,
  count,
  children,
}: {
  to: Route;
  active: boolean;
  icon?: ReactNode;
  count?: number | undefined;
  children: ReactNode;
}) {
  return (
    <a
      href={href(to)}
      aria-current={active ? "page" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 9,
        padding: "7px 10px",
        borderRadius: 7,
        textDecoration: "none",
        fontSize: 13,
        color: active ? C.text : C.subtle,
        background: active ? C.card2 : "transparent",
        borderLeft: `2px solid ${active ? C.accent : "transparent"}`,
      }}
    >
      {icon}
      <span style={{ flex: 1 }}>{children}</span>
      {count !== undefined && (
        <span style={{ color: C.faint, fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
          {count.toLocaleString()}
        </span>
      )}
    </a>
  );
}
