import type { AdminOverview, AdminTablePage, AdminUser } from "@repo/contracts";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import type { AdminRouteDeps } from "../src/admin-routes.ts";
import { buildApp } from "../src/app.ts";
import type { AuthGate, AuthUser } from "../src/auth.ts";

const OVERVIEW: AdminOverview = {
  generatedAt: "2026-12-10T12:00:00.000Z",
  databaseBytes: 41_000_000,
  users: 1,
  tables: [
    {
      name: "investigations",
      label: "Investigations",
      product: "nexus",
      rows: 274,
      latestAt: "2026-12-10T11:59:00.000Z",
    },
  ],
};
const USERS: AdminUser[] = [
  {
    id: "u1",
    email: "owner@example.com",
    role: "admin",
    createdAt: "2026-12-09T00:00:00.000Z",
    lastSignInAt: null,
    confirmedAt: "2026-12-09T00:00:00.000Z",
  },
];
const PAGE: AdminTablePage = {
  table: "watchlist",
  label: "Watchlist",
  product: "nexus",
  total: 1,
  limit: 50,
  offset: 0,
  orderBy: "created_at",
  columns: [{ name: "symbol", type: "text" }],
  rows: [{ symbol: "JUP" }],
};

function setup(user: AuthUser | null, adminEmails = ["owner@example.com"]) {
  const page = vi.fn(async (table: string) => (table === "watchlist" ? PAGE : null));
  const auth: AuthGate = {
    authenticate: async (header) => (header ? user : null),
    signIn: async () => {
      throw new Error("not used");
    },
    refresh: async () => {
      throw new Error("not used");
    },
    signUp: async () => {
      throw new Error("not used");
    },
    changePassword: async () => {
      throw new Error("not used");
    },
  };
  const admin: AdminRouteDeps = {
    store: { overview: async () => OVERVIEW, users: async () => USERS, page },
    adminEmails,
    now: () => Date.parse("2026-12-10T12:00:00Z"),
  };
  const appPromise = buildApp({
    logger: pino({ level: "silent" }),
    corsOrigins: [],
    auth,
    coingecko: { ping: async () => ({ gecko_says: "ok" }), plan: "demo" },
    helius: { getSlot: async () => 1, cluster: "mainnet" },
    admin,
  });
  return { appPromise, page };
}

const owner: AuthUser = { id: "u1", email: "Owner@Example.com", role: "admin" };
const stranger: AuthUser = { id: "u2", email: "someone@example.com", role: "admin" };
const signedIn = { authorization: "Bearer token" };

describe("admin routes", () => {
  it("requires a session", async () => {
    const app = await setup(owner).appPromise;
    const response = await app.inject({ method: "GET", url: "/v1/admin/overview" });
    expect(response.statusCode).toBe(401);
  });

  it("refuses signed-in users who are not on the allowlist, whatever their role", async () => {
    const app = await setup(stranger).appPromise;
    for (const url of ["/v1/admin/me", "/v1/admin/overview", "/v1/admin/users"]) {
      const response = await app.inject({ method: "GET", url, headers: signedIn });
      expect(response.statusCode).toBe(403);
    }
  });

  it("refuses everyone when no admin emails are configured", async () => {
    const app = await setup(owner, []).appPromise;
    const response = await app.inject({ method: "GET", url: "/v1/admin/me", headers: signedIn });
    expect(response.statusCode).toBe(403);
  });

  it("serves the overview, users and the signed-in email to an allowed admin", async () => {
    const app = await setup(owner).appPromise;
    const me = await app.inject({ method: "GET", url: "/v1/admin/me", headers: signedIn });
    expect(me.json()).toEqual({ email: "Owner@Example.com" });
    const overview = await app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: signedIn,
    });
    expect(overview.json()).toEqual(OVERVIEW);
    const users = await app.inject({ method: "GET", url: "/v1/admin/users", headers: signedIn });
    expect(users.json()).toEqual(USERS);
  });

  it("pages a table, validates paging and 404s tables off the allowlist", async () => {
    const { appPromise, page } = setup(owner);
    const app = await appPromise;
    const ok = await app.inject({
      method: "GET",
      url: "/v1/admin/tables/watchlist?limit=20&offset=40",
      headers: signedIn,
    });
    expect(ok.json()).toEqual(PAGE);
    expect(page).toHaveBeenCalledWith("watchlist", 20, 40);

    const bad = await app.inject({
      method: "GET",
      url: "/v1/admin/tables/watchlist?limit=5000",
      headers: signedIn,
    });
    expect(bad.statusCode).toBe(400);

    const missing = await app.inject({
      method: "GET",
      url: "/v1/admin/tables/pg_authid",
      headers: signedIn,
    });
    expect(missing.statusCode).toBe(404);
  });
});
