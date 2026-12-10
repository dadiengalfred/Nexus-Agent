import type { AdminCell } from "@repo/contracts";
import { ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import { button, C, Card, mono, Notice, PageHeader } from "../lib/ui.tsx";
import { useLoad } from "../lib/useLoad.ts";

const PAGE_SIZE = 50;

function show(cell: AdminCell | undefined): string {
  if (cell === null || cell === undefined) return "";
  return typeof cell === "string" ? cell : String(cell);
}

/** Pretty-prints JSON text when it parses; values cut short by the server stay as they are. */
function pretty(cell: AdminCell | undefined): string {
  const text = show(cell);
  if (typeof cell === "string" && /^[[{]/.test(text)) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}

export default function TablePage({ table }: { table: string }) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<Record<string, AdminCell> | null>(null);
  const { data, error, loading, reload } = useLoad(`${table}:${offset}`, () =>
    api.table(table, PAGE_SIZE, offset),
  );

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const last = data ? Math.min(data.offset + data.rows.length, data.total) : 0;

  return (
    <div>
      <PageHeader
        title={data?.label ?? table}
        subtitle={
          data ? (
            <>
              <span style={mono}>{data.table}</span> · {data.total.toLocaleString()} rows · newest
              first by <span style={mono}>{data.orderBy}</span>
            </>
          ) : (
            "Loading…"
          )
        }
        actions={
          <>
            <button type="button" onClick={reload} disabled={loading} style={button}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              style={button}
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              aria-label="Newer rows"
            >
              <ChevronLeft size={14} />
            </button>
            <span style={{ color: C.subtle, fontSize: 13, alignSelf: "center" }}>
              {data && data.total > 0 ? `${data.offset + 1}–${last}` : "0"}
            </span>
            <button
              type="button"
              style={button}
              disabled={!data || last >= data.total || loading}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              aria-label="Older rows"
            >
              <ChevronRight size={14} />
            </button>
          </>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {data && data.rows.length === 0 && <Notice tone="info">This table is empty.</Notice>}
      {data && data.rows.length > 0 && (
        <Card style={{ overflow: "auto", maxHeight: "calc(100vh - 170px)" }}>
          <table style={{ borderCollapse: "collapse", minWidth: "100%" }}>
            <thead style={{ position: "sticky", top: 0, background: C.card, zIndex: 1 }}>
              <tr>
                {data.columns.map((column) => (
                  <th
                    key={column.name}
                    style={{
                      textAlign: "left",
                      padding: "9px 12px",
                      borderBottom: `1px solid ${C.border}`,
                      whiteSpace: "nowrap",
                      fontWeight: 500,
                      fontSize: 12,
                      color: C.muted,
                    }}
                  >
                    {column.name}
                    <div style={{ color: C.faint, fontWeight: 400, fontSize: 11 }}>
                      {column.type}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => (
                <tr
                  // Rows have no shared key column across tables; position within the page is stable.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above.
                  key={index}
                  onClick={() => setOpen(row)}
                  style={{ cursor: "pointer" }}
                >
                  {data.columns.map((column) => (
                    <td
                      key={column.name}
                      title={show(row[column.name])}
                      style={{
                        ...mono,
                        padding: "8px 12px",
                        borderBottom: `1px solid ${C.border2}`,
                        whiteSpace: "nowrap",
                        maxWidth: 280,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        fontSize: 12,
                        color: row[column.name] === null ? C.faint : C.muted,
                      }}
                    >
                      {row[column.name] === null ? "null" : show(row[column.name])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {open && data && (
        <div style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex" }}>
          <button
            type="button"
            aria-label="Close row"
            onClick={() => setOpen(null)}
            style={{ flex: 1, background: "rgba(0,0,0,0.55)", border: "none" }}
          />
          <aside
            style={{
              width: "min(560px, 100%)",
              background: C.side,
              borderLeft: `1px solid ${C.border}`,
              overflowY: "auto",
              padding: 20,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
              <div style={{ flex: 1, fontWeight: 600 }}>{data.label} row</div>
              <button
                type="button"
                onClick={() => setOpen(null)}
                aria-label="Close row"
                style={{ background: "none", border: "none", color: C.subtle, cursor: "pointer" }}
              >
                <X size={18} />
              </button>
            </div>
            {data.columns.map((column) => (
              <div key={column.name} style={{ marginBottom: 14 }}>
                <div style={{ color: C.faint, fontSize: 12, marginBottom: 4 }}>
                  {column.name} <span style={{ color: C.border }}>·</span> {column.type}
                </div>
                <pre
                  style={{
                    ...mono,
                    background: C.card,
                    border: `1px solid ${C.border2}`,
                    borderRadius: 6,
                    padding: "8px 10px",
                    fontSize: 12,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    color: open[column.name] === null ? C.faint : C.muted,
                  }}
                >
                  {open[column.name] === null ? "null" : pretty(open[column.name])}
                </pre>
              </div>
            ))}
            <p style={{ color: C.faint, fontSize: 12 }}>
              Long text and JSON are cut to 400 characters (ending in …). Use the database viewer
              for full values.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
