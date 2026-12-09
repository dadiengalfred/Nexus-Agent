import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import type { AuthGate } from "../src/auth.ts";

function setup(overrides: { ping?: () => Promise<{ gecko_says: string }> } = {}) {
  let clock = 1_000_000;
  const ping = vi.fn(overrides.ping ?? (async () => ({ gecko_says: "(V3) To the Moon!" })));
  const getSlot = vi.fn(async () => 123);
  const appPromise = buildApp({
    logger: pino({ level: "silent" }),
    corsOrigins: ["http://localhost:3000"],
    auth: signedInAdmin,
    coingecko: { ping, plan: "demo" },
    helius: { getSlot, cluster: "mainnet" },
    now: () => clock,
  });
  return {
    appPromise,
    ping,
    getSlot,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("api", () => {
  it("serves health", async () => {
    const app = await setup().appPromise;
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("returns a structured 404", async () => {
    const app = await setup().appPromise;
    const response = await app.inject({ method: "GET", url: "/nope" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("reports provider status and caches it", async () => {
    const { appPromise, ping, getSlot, advance } = setup();
    const app = await appPromise;

    const first = await app.inject({ method: "GET", url: "/v1/status/providers" });
    expect(first.json()).toMatchObject({
      coingecko: { plan: "demo" },
      helius: { cluster: "mainnet" },
      providers: {
        coingecko: { ok: true, detail: "(V3) To the Moon!" },
        helius: { ok: true, detail: "slot 123" },
      },
    });

    await app.inject({ method: "GET", url: "/v1/status/providers" });
    expect(ping).toHaveBeenCalledTimes(1);

    advance(31_000);
    await app.inject({ method: "GET", url: "/v1/status/providers" });
    expect(ping).toHaveBeenCalledTimes(2);
    expect(getSlot).toHaveBeenCalledTimes(2);
  });

  it("reports a failing provider without failing the request", async () => {
    const app = await setup({
      ping: async () => {
        throw new Error("coingecko responded 401");
      },
    }).appPromise;

    const response = await app.inject({ method: "GET", url: "/v1/status/providers" });
    expect(response.statusCode).toBe(200);
    expect(response.json().providers.coingecko).toMatchObject({
      ok: false,
      error: "coingecko responded 401",
    });
  });
});

// These tests cover the routes behind the gate; test/auth.test.ts covers the gate itself.
const signedInAdmin: AuthGate = {
  authenticate: async () => ({ id: "u1", email: "admin@example.com", role: "admin" }),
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
