import { describe, expect, it } from "vitest";
import { ADMIN_CELL_MAX, ADMIN_TABLES, adminTable, toAdminCell } from "../src/admin.ts";

describe("admin cells", () => {
  it("keeps JSON-safe scalars and converts the rest without losing precision", () => {
    expect(toAdminCell(null)).toBeNull();
    expect(toAdminCell(undefined)).toBeNull();
    expect(toAdminCell(true)).toBe(true);
    expect(toAdminCell(42)).toBe(42);
    expect(toAdminCell(Number.NaN)).toBe("NaN");
    expect(toAdminCell(12345678901234567890n)).toBe("12345678901234567890");
    expect(toAdminCell("0.0000019345")).toBe("0.0000019345");
    expect(toAdminCell(new Date("2026-12-10T12:00:00Z"))).toBe("2026-12-10T12:00:00.000Z");
    expect(toAdminCell(new Uint8Array(3))).toBe("<3 bytes>");
    expect(toAdminCell({ a: 1 })).toBe('{"a":1}');
  });

  it("cuts long text and marks the cut", () => {
    const cell = toAdminCell("x".repeat(ADMIN_CELL_MAX + 1));
    expect(cell).toBe(`${"x".repeat(ADMIN_CELL_MAX)}…`);
    expect(toAdminCell("x".repeat(ADMIN_CELL_MAX))).toBe("x".repeat(ADMIN_CELL_MAX));
  });
});

describe("admin table allowlist", () => {
  it("only knows the listed tables, so names never come from the request", () => {
    expect(adminTable("investigations")?.orderBy).toBe("created_at");
    expect(adminTable("pg_authid")).toBeNull();
    expect(adminTable('investigations"; drop table x; --')).toBeNull();
    expect(new Set(ADMIN_TABLES.map((table) => table.name)).size).toBe(ADMIN_TABLES.length);
  });
});
