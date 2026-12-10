import type {
  AdminCell,
  AdminColumn,
  AdminOverview,
  AdminProduct,
  AdminTablePage,
  AdminUser,
} from "@repo/contracts";
import { z } from "zod";
import type { Sql } from "./client.ts";

interface AdminTableSpec {
  name: string;
  label: string;
  product: AdminProduct;
  /** Timestamp column rows are sorted by, newest first. */
  orderBy: string;
}

/**
 * The only tables the admin panel may read. Table and column names in admin queries come from
 * this list or from the catalog, never from the request, so they can be spliced into SQL.
 */
export const ADMIN_TABLES = [
  { name: "investigations", label: "Investigations", product: "nexus", orderBy: "created_at" },
  { name: "alerts", label: "Alerts", product: "nexus", orderBy: "created_at" },
  {
    name: "market_observations",
    label: "Market observations",
    product: "nexus",
    orderBy: "fetched_at",
  },
  { name: "market_events", label: "Market events", product: "nexus", orderBy: "detected_at" },
  { name: "gap_scans", label: "Gap scans", product: "nexus", orderBy: "scanned_at" },
  { name: "watchlist", label: "Watchlist", product: "nexus", orderBy: "created_at" },
  { name: "nexus_settings", label: "Settings", product: "nexus", orderBy: "updated_at" },
  { name: "keel_analyses", label: "Analyses", product: "keel", orderBy: "created_at" },
  { name: "keel_paper_accounts", label: "Paper accounts", product: "keel", orderBy: "created_at" },
  { name: "keel_paper_fills", label: "Paper fills", product: "keel", orderBy: "created_at" },
  { name: "keel_paper_ledger", label: "Paper ledger", product: "keel", orderBy: "created_at" },
  { name: "stratum_snapshots", label: "Snapshots", product: "stratum", orderBy: "created_at" },
  { name: "stratum_alerts", label: "Early-warning alerts", product: "stratum", orderBy: "at" },
  { name: "stratum_reports", label: "Shared reports", product: "stratum", orderBy: "created_at" },
  { name: "stratum_cases", label: "Case studies", product: "stratum", orderBy: "created_at" },
] as const satisfies readonly AdminTableSpec[];

export type AdminTableName = (typeof ADMIN_TABLES)[number]["name"];

export function adminTable(name: string): AdminTableSpec | null {
  return ADMIN_TABLES.find((table) => table.name === name) ?? null;
}

/** Longer text, JSON and arrays are cut to this many characters; the panel is for browsing. */
export const ADMIN_CELL_MAX = 400;
const LONG_TYPES = new Set(["json", "jsonb", "text", "ARRAY", "bytea", "USER-DEFINED"]);

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

const iso = (value: Date | null) => (value ? value.toISOString() : null);

function clip(text: string): string {
  return text.length > ADMIN_CELL_MAX ? `${text.slice(0, ADMIN_CELL_MAX)}…` : text;
}

/** Any value the driver returns, as something JSON can carry without losing precision. */
export function toAdminCell(value: unknown): AdminCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean" || typeof value === "string") {
    return typeof value === "string" ? clip(value) : value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `<${value.byteLength} bytes>`;
  return clip(JSON.stringify(value) ?? "");
}

const CountRow = z.object({ n: z.number().int(), latest: z.date().nullable() });
const ColumnRow = z.object({ name: z.string(), type: z.string() });
const UserRow = z.object({
  id: z.string(),
  email: z.string().nullable(),
  role: z.string().nullable(),
  created_at: z.date().nullable(),
  last_sign_in_at: z.date().nullable(),
  email_confirmed_at: z.date().nullable(),
});

/** Read-only queries behind the internal admin panel. */
export class AdminStore {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  async overview(now: Date): Promise<AdminOverview> {
    const tables = await Promise.all(
      ADMIN_TABLES.map(async (table) => {
        const [row] = await this.#sql.unsafe(
          `select count(*)::int as n, max(${ident(table.orderBy)}) as latest from public.${ident(table.name)}`,
        );
        const parsed = CountRow.parse(row);
        return {
          name: table.name,
          label: table.label,
          product: table.product,
          rows: parsed.n,
          latestAt: iso(parsed.latest),
        };
      }),
    );
    const [size] = await this.#sql`
      select pg_database_size(current_database())::text as bytes,
             (select count(*)::int from auth.users) as users`;
    const parsed = z.object({ bytes: z.coerce.number(), users: z.number().int() }).parse(size);
    return {
      generatedAt: now.toISOString(),
      databaseBytes: parsed.bytes,
      users: parsed.users,
      tables,
    };
  }

  async users(): Promise<AdminUser[]> {
    const rows = await this.#sql`
      select id::text as id, email, raw_app_meta_data->>'nexus_role' as role, created_at,
             last_sign_in_at, email_confirmed_at
      from auth.users order by created_at desc`;
    return z
      .array(UserRow)
      .parse(rows)
      .map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        createdAt: iso(row.created_at),
        lastSignInAt: iso(row.last_sign_in_at),
        confirmedAt: iso(row.email_confirmed_at),
      }));
  }

  /** One page of a table, newest first; null when the table is not on the allowlist. */
  async page(name: string, limit: number, offset: number): Promise<AdminTablePage | null> {
    const table = adminTable(name);
    if (!table) return null;
    const columns: AdminColumn[] = z.array(ColumnRow).parse(
      await this.#sql`
        select column_name as name, data_type as type from information_schema.columns
        where table_schema = 'public' and table_name = ${table.name}
        order by ordinal_position`,
    );
    // Long values are cut in the database so a page never pulls whole snapshots over the wire.
    const select = columns
      .map((column) =>
        LONG_TYPES.has(column.type)
          ? `left(${ident(column.name)}::text, ${ADMIN_CELL_MAX + 1}) as ${ident(column.name)}`
          : ident(column.name),
      )
      .join(", ");
    const from = `public.${ident(table.name)}`;
    const rows = await this.#sql.unsafe(
      `select ${select} from ${from} order by ${ident(table.orderBy)} desc nulls last limit $1 offset $2`,
      [limit, offset],
    );
    const [count] = await this.#sql.unsafe(`select count(*)::int as n from ${from}`);
    return {
      table: table.name,
      label: table.label,
      product: table.product,
      total: z.object({ n: z.number().int() }).parse(count).n,
      limit,
      offset,
      orderBy: table.orderBy,
      columns,
      rows: z
        .array(z.record(z.string(), z.unknown()))
        .parse(rows)
        .map((row) =>
          Object.fromEntries(Object.entries(row).map(([key, value]) => [key, toAdminCell(value)])),
        ),
    };
  }
}
