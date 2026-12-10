import { RefreshCw } from "lucide-react";
import { api } from "../lib/api.ts";
import { button, C, Card, dateTime, mono, Notice, PageHeader, timeAgo } from "../lib/ui.tsx";
import { useLoad } from "../lib/useLoad.ts";

const th = {
  textAlign: "left" as const,
  padding: "10px 14px",
  color: C.faint,
  fontWeight: 500,
  fontSize: 12,
  borderBottom: `1px solid ${C.border}`,
  whiteSpace: "nowrap" as const,
};
const td = {
  padding: "10px 14px",
  borderBottom: `1px solid ${C.border2}`,
  whiteSpace: "nowrap" as const,
  fontSize: 13,
};

export default function UsersPage() {
  const { data, error, loading, reload } = useLoad("users", api.users);
  return (
    <div style={{ maxWidth: 1100 }}>
      <PageHeader
        title="Users"
        subtitle={
          data ? `${data.length} account${data.length === 1 ? "" : "s"}, newest first` : "Loading…"
        }
        actions={
          <button type="button" onClick={reload} disabled={loading} style={button}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {data && (
        <Card style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Email</th>
                <th style={th}>Role</th>
                <th style={th}>Created</th>
                <th style={th}>Last sign-in</th>
                <th style={th}>Confirmed</th>
                <th style={th}>ID</th>
              </tr>
            </thead>
            <tbody>
              {data.map((user) => (
                <tr key={user.id}>
                  <td style={{ ...td, color: C.text }}>{user.email ?? "—"}</td>
                  <td style={td}>
                    <span
                      style={{
                        background: C.accentSoft,
                        color: C.accent,
                        borderRadius: 5,
                        padding: "2px 7px",
                        fontSize: 12,
                      }}
                    >
                      {user.role ?? "none"}
                    </span>
                  </td>
                  <td style={td} title={dateTime(user.createdAt)}>
                    {timeAgo(user.createdAt)}
                  </td>
                  <td style={td} title={dateTime(user.lastSignInAt)}>
                    {timeAgo(user.lastSignInAt)}
                  </td>
                  <td style={{ ...td, color: user.confirmedAt ? C.green : C.faint }}>
                    {user.confirmedAt ? "Yes" : "No"}
                  </td>
                  <td style={{ ...td, ...mono, color: C.faint, fontSize: 12 }}>{user.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
