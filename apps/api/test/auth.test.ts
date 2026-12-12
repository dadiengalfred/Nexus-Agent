import { exportJWK, generateKeyPair, SignJWT } from "jose";
import pino from "pino";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import { createSupabaseAuth } from "../src/auth.ts";

const SUPABASE = "https://project.supabase.co";
const ISSUER = `${SUPABASE}/auth/v1`;
let privateKey: CryptoKey;
let jwk: Record<string, unknown>;

beforeAll(async () => {
  const pair = await generateKeyPair("ES256", { extractable: true });
  privateKey = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "ES256" };
});

function sign(claims: Record<string, unknown>, issuer = ISSUER) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setSubject("user-1")
    .setIssuer(issuer)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
}

function setup(
  token: { status: number; body: unknown } = { status: 400, body: {} },
  signup: { status: number; body: unknown } = { status: 200, body: { id: "user-1" } },
  user: { status: number; body: unknown } = { status: 200, body: { id: "user-1" } },
  demoEmail: string | null = null,
) {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url.endsWith("/.well-known/jwks.json")) {
      return new Response(JSON.stringify({ keys: [jwk] }));
    }
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify(user.body), { status: user.status });
    }
    if (url.endsWith("/auth/v1/signup")) {
      return new Response(JSON.stringify(signup.body), { status: signup.status });
    }
    if (url.includes("/token?grant_type=")) {
      return new Response(JSON.stringify(token.body), { status: token.status });
    }
    return new Response("not found", { status: 404 });
  });
  const auth = createSupabaseAuth({
    supabaseUrl: SUPABASE,
    publishableKey: "pub",
    adminToken: "script-secret",
    fetch: fetchImpl,
  });
  const app = buildApp({
    logger: pino({ level: "silent" }),
    corsOrigins: [],
    coingecko: { ping: async () => ({ gecko_says: "ok" }), plan: "demo" },
    helius: { getSlot: async () => 1, cluster: "mainnet" },
    auth,
    demoEmail,
  });
  return { app, fetchImpl };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe("auth gate", () => {
  it("leaves health open and rejects requests without a session", async () => {
    const app = await setup().app;
    expect((await app.inject({ url: "/health" })).statusCode).toBe(200);
    const res = await app.inject({ url: "/v1/status/providers" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthorized");
  });

  it("accepts a Supabase token carrying a Nexus role", async () => {
    const app = await setup().app;
    const token = await sign({ app_metadata: { nexus_role: "viewer" } });
    const res = await app.inject({ url: "/v1/status/providers", headers: bearer(token) });
    expect(res.statusCode).toBe(200);
  });

  it("rejects valid users without a role, forged issuers and garbage", async () => {
    const app = await setup().app;
    for (const token of [
      await sign({}),
      await sign({ app_metadata: { nexus_role: "admin" } }, "https://evil.example/auth/v1"),
      "not-a-jwt",
    ]) {
      const res = await app.inject({ url: "/v1/status/providers", headers: bearer(token) });
      expect(res.statusCode).toBe(401);
    }
  });

  it("keeps viewers read-only and lets admins and the admin token write", async () => {
    const app = await setup().app;
    const viewer = await sign({ app_metadata: { nexus_role: "viewer" } });
    const admin = await sign({ app_metadata: { nexus_role: "admin" } });
    const post = (headers: Record<string, string>) =>
      app.inject({ method: "POST", url: "/v1/runs", headers, payload: {} });

    expect((await post(bearer(viewer))).statusCode).toBe(403);
    // Past the gate, the route does not exist in this app: 404 means the gate let it through.
    expect((await post(bearer(admin))).statusCode).toBe(404);
    expect((await post(bearer("script-secret"))).statusCode).toBe(404);
  });

  it("signs in through Supabase and returns the session with the role", async () => {
    const access = await sign({ email: "a@example.com", app_metadata: { nexus_role: "admin" } });
    const { app, fetchImpl } = setup({
      status: 200,
      body: { access_token: access, refresh_token: "r1", expires_in: 3600 },
    });
    const res = await (await app).inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { email: "a@example.com", password: "pw" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ refreshToken: "r1", user: { role: "admin" } });
    const call = fetchImpl.mock.calls.find(([url]) => String(url).includes("grant_type=password"));
    expect(new Headers(call?.[1]?.headers).get("apikey")).toBe("pub");
  });

  it("refuses sign-in for wrong passwords and for accounts without a role", async () => {
    const wrong = await setup({ status: 400, body: { error: "invalid_grant" } }).app;
    const login = { method: "POST" as const, url: "/v1/auth/login" };
    const payload = { email: "a@example.com", password: "pw" };
    expect((await wrong.inject({ ...login, payload })).statusCode).toBe(401);

    // A rejected server key is not the user's fault and must not read as a wrong password.
    for (const status of [401, 403]) {
      const badKey = await setup({ status, body: { message: "Invalid API key" } }).app;
      const res = await badKey.inject({ ...login, payload });
      expect(res.statusCode).toBe(502);
      expect(res.json().error.message).toMatch(/misconfigured/);
      const signupRes = await (
        await setup(undefined, { status, body: { message: "Invalid API key" } }).app
      ).inject({
        method: "POST",
        url: "/v1/auth/signup",
        payload: { ...payload, password: "long-enough" },
      });
      expect(signupRes.statusCode).toBe(502);
    }

    const access = await sign({});
    const noRole = await setup({
      status: 200,
      body: { access_token: access, refresh_token: "r", expires_in: 3600 },
    }).app;
    const res = await noRole.inject({ ...login, payload });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("forbidden");
  });
});

describe("sign-up", () => {
  const signup = { method: "POST" as const, url: "/v1/auth/signup" };
  const payload = { email: "new@example.com", password: "long-enough" };

  it("creates the account, then signs it in to get a token carrying the role", async () => {
    const access = await sign({ app_metadata: { nexus_role: "admin" } });
    const { app, fetchImpl } = setup({
      status: 200,
      body: { access_token: access, refresh_token: "r1", expires_in: 3600 },
    });
    const res = await (await app).inject({ ...signup, payload });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ user: { role: "admin" } });
    const urls = fetchImpl.mock.calls.map(([url]) => String(url));
    expect(urls.findIndex((u) => u.endsWith("/signup"))).toBeLessThan(
      urls.findIndex((u) => u.includes("grant_type=password")),
    );
  });

  it("rejects short passwords before calling Supabase", async () => {
    const { app, fetchImpl } = setup();
    const res = await (await app).inject({ ...signup, payload: { ...payload, password: "short" } });
    expect(res.statusCode).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("explains a taken email without echoing Supabase's message", async () => {
    const app = await setup(undefined, {
      status: 422,
      body: { code: 422, error_code: "user_already_exists", msg: "internal detail" },
    }).app;
    const res = await app.inject({ ...signup, payload });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toMatch(/already exists/);
    expect(JSON.stringify(res.json())).not.toContain("internal detail");
  });

  it("says so when the project still requires email confirmation", async () => {
    const app = await setup({ status: 400, body: { error_code: "email_not_confirmed" } }).app;
    const res = await app.inject({ ...signup, payload });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/email confirmation/);
  });
});

describe("change password", () => {
  const change = { method: "POST" as const, url: "/v1/auth/password" };
  const payload = { currentPassword: "old-password", newPassword: "new-password-1" };

  async function signedIn(role: "admin" | "viewer") {
    return sign({ email: "a@example.com", app_metadata: { nexus_role: role } });
  }

  it("re-checks the current password, then updates it with the fresh token", async () => {
    const fresh = await signedIn("viewer");
    const { app, fetchImpl } = setup({
      status: 200,
      body: { access_token: fresh, refresh_token: "r", expires_in: 3600 },
    });
    const res = await (await app).inject({
      ...change,
      headers: bearer(await signedIn("viewer")),
      payload,
    });
    expect(res.statusCode).toBe(200);
    const put = fetchImpl.mock.calls.find(([url]) => String(url).endsWith("/auth/v1/user"));
    expect(put?.[1]?.method).toBe("PUT");
    expect(new Headers(put?.[1]?.headers).get("authorization")).toBe(`Bearer ${fresh}`);
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ password: "new-password-1" });
  });

  it("needs a session and the right current password", async () => {
    const app = await setup({ status: 400, body: { error_code: "invalid_credentials" } }).app;
    expect((await app.inject({ ...change, payload })).statusCode).toBe(401);
    const res = await app.inject({ ...change, headers: bearer(await signedIn("admin")), payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe("Current password is wrong");
  });

  it("refuses for the shared judge account, without touching Supabase", async () => {
    const { app, fetchImpl } = setup(undefined, undefined, undefined, "a@example.com");
    const res = await (await app).inject({
      ...change,
      headers: bearer(await signedIn("viewer")),
      payload,
    });
    expect(res.statusCode).toBe(403);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith("/auth/v1/user"))).toBe(false);
  });

  it("explains a reused password", async () => {
    const fresh = await signedIn("admin");
    const app = await setup(
      { status: 200, body: { access_token: fresh, refresh_token: "r", expires_in: 3600 } },
      undefined,
      { status: 422, body: { error_code: "same_password" } },
    ).app;
    const res = await app.inject({ ...change, headers: bearer(fresh), payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/differ/);
  });
});
