import { createHash, timingSafeEqual } from "node:crypto";
import { HttpClient, UpstreamError } from "@repo/http";
import { createLocalJWKSet, type JSONWebKeySet, errors as joseErrors, jwtVerify } from "jose";
import { z } from "zod";

/** `viewer` can read everything; only `admin` can start runs or change settings. */
export const Role = z.enum(["admin", "viewer"]);
export type Role = z.infer<typeof Role>;

export interface AuthUser {
  id: string;
  email: string | null;
  role: Role;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: AuthUser;
}

type AuthErrorStatus = 400 | 401 | 403 | 409 | 429 | 502;

export class AuthError extends Error {
  override name = "AuthError";
  readonly status: AuthErrorStatus;
  constructor(status: AuthErrorStatus, message: string) {
    super(message);
    this.status = status;
  }
}

export interface AuthGate {
  /** The user behind an `Authorization` header, or null when it is missing or invalid. */
  authenticate(header: string | undefined): Promise<AuthUser | null>;
  signIn(email: string, password: string): Promise<Session>;
  /** Changes the signed-in user's password after re-checking the current one. */
  changePassword(user: AuthUser, currentPassword: string, newPassword: string): Promise<void>;
  /** Creates an account, then signs it in. */
  signUp(email: string, password: string): Promise<Session>;
  refresh(refreshToken: string): Promise<Session>;
}

export interface SupabaseAuthOptions {
  supabaseUrl: string;
  publishableKey: string;
  /** Lets scripts call write routes without a user session. */
  adminToken?: string | null;
  fetch?: typeof fetch;
  now?: () => number;
}

const JWKS_TTL_MS = 10 * 60_000;
const JWKS_MIN_REFETCH_MS = 60_000;

const Jwks = z.object({ keys: z.array(z.record(z.string(), z.unknown())) });
const TokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number().int().optional(),
  expires_in: z.number().int().positive(),
});
// GoTrue's error body; only `code` decides what the user is told, never the raw message.
const SupabaseErrorBody = z.object({
  error_code: z.string().optional(),
  code: z.union([z.string(), z.number()]).optional(),
});
const KNOWN_ERRORS: Record<string, [AuthErrorStatus, string]> = {
  user_already_exists: [409, "An account with this email already exists; sign in instead"],
  email_exists: [409, "An account with this email already exists; sign in instead"],
  weak_password: [400, "Choose a stronger password"],
  same_password: [400, "The new password must differ from the current one"],
  email_address_invalid: [400, "That email address is not valid"],
  validation_failed: [400, "That email address is not valid"],
  signup_disabled: [403, "New accounts are switched off"],
  email_provider_disabled: [403, "New accounts are switched off"],
  over_request_rate_limit: [429, "Too many attempts; try again later"],
  over_email_send_rate_limit: [429, "Too many attempts; try again later"],
};

/**
 * Supabase answers bad credentials with 400; 401 or 403 means it refused this server's own key
 * (wrong or corrupted publishable key, wrong project). Reporting that as "wrong password" sends
 * users after a problem only an operator can fix.
 */
const MISCONFIGURED = "Sign-in service misconfigured; contact the operator";
const rejectsServer = (error: UpstreamError) => error.status === 401 || error.status === 403;

// The role lives in app_metadata, which only the service key can write; users cannot grant it.
const Claims = z.object({
  sub: z.string().min(1),
  email: z.string().optional(),
  app_metadata: z.object({ nexus_role: Role.optional() }).optional(),
});

export function createSupabaseAuth(options: SupabaseAuthOptions): AuthGate {
  const now = options.now ?? Date.now;
  const authBase = `${options.supabaseUrl.replace(/\/$/, "")}/auth/v1`;
  const http = new HttpClient({
    service: "supabase-auth",
    baseUrl: authBase,
    headers: { apikey: options.publishableKey },
    timeoutMs: 10_000,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  let jwks: { at: number; set: ReturnType<typeof createLocalJWKSet> } | undefined;
  async function keySet(force: boolean) {
    const age = jwks ? now() - jwks.at : Number.POSITIVE_INFINITY;
    if (!jwks || age > JWKS_TTL_MS || (force && age > JWKS_MIN_REFETCH_MS)) {
      const body = await http.request({ path: ".well-known/jwks.json", schema: Jwks });
      // Shape checked by zod above; jose validates each key itself when it imports it.
      jwks = { at: now(), set: createLocalJWKSet(body as JSONWebKeySet) };
    }
    return jwks.set;
  }

  async function verify(token: string): Promise<AuthUser | null> {
    const check = async (force: boolean) =>
      jwtVerify(token, await keySet(force), {
        issuer: authBase,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"],
      });
    let payload: unknown;
    try {
      payload = (await check(false)).payload;
    } catch (error) {
      // Supabase rotated its signing key since we last fetched the set.
      if (!(error instanceof joseErrors.JWKSNoMatchingKey)) return null;
      try {
        payload = (await check(true)).payload;
      } catch {
        return null;
      }
    }
    const claims = Claims.safeParse(payload);
    const role = claims.success ? claims.data.app_metadata?.nexus_role : undefined;
    if (!claims.success || !role) return null;
    return { id: claims.data.sub, email: claims.data.email ?? null, role };
  }

  async function token(grant: "password" | "refresh_token", body: unknown): Promise<Session> {
    let response: z.infer<typeof TokenResponse>;
    try {
      response = await http.request({
        method: "POST",
        path: "token",
        query: { grant_type: grant },
        body,
        schema: TokenResponse,
        retry: false,
      });
    } catch (error) {
      if (error instanceof UpstreamError && error.kind === "http" && error.status !== undefined) {
        if (error.status === 429) throw new AuthError(429, "Too many attempts; try again later");
        if (rejectsServer(error)) throw new AuthError(502, MISCONFIGURED);
        if (error.status < 500) {
          throw new AuthError(
            401,
            grant === "password" ? "Wrong email or password" : "Session expired",
          );
        }
      }
      throw new AuthError(502, "Sign-in service unavailable");
    }
    const user = await verify(response.access_token);
    if (!user) throw new AuthError(403, "This account has no access to Nexus");
    return {
      accessToken: response.access_token,
      refreshToken: response.refresh_token,
      expiresAt: response.expires_at
        ? response.expires_at * 1000
        : now() + response.expires_in * 1000,
      user,
    };
  }

  async function signUp(email: string, password: string): Promise<Session> {
    try {
      await http.request({
        method: "POST",
        path: "signup",
        body: { email, password },
        schema: z.unknown(),
        retry: false,
      });
    } catch (error) {
      throw supabaseError(error, "Could not create the account");
    }
    // Sign in fresh rather than trust the sign-up response: the role is set by a database
    // trigger, and only a token minted after the insert is guaranteed to carry it.
    try {
      return await token("password", { email, password });
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) {
        throw new AuthError(
          403,
          "Account created, but it needs email confirmation before it can sign in",
        );
      }
      throw error;
    }
  }

  async function changePassword(user: AuthUser, current: string, next: string): Promise<void> {
    if (!user.email) throw new AuthError(403, "This account has no password to change");
    // Re-check the current password so a stolen session alone cannot lock the owner out.
    let fresh: Session;
    try {
      fresh = await token("password", { email: user.email, password: current });
    } catch (error) {
      if (error instanceof AuthError && error.status === 401) {
        throw new AuthError(400, "Current password is wrong");
      }
      throw error;
    }
    try {
      await http.request({
        method: "PUT",
        path: "user",
        headers: { authorization: `Bearer ${fresh.accessToken}` },
        body: { password: next },
        schema: z.unknown(),
        retry: false,
      });
    } catch (error) {
      throw supabaseError(error, "Could not change the password");
    }
  }

  return {
    async authenticate(header) {
      const presented = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
      if (!presented) return null;
      if (options.adminToken && sameSecret(presented, options.adminToken)) {
        return { id: "admin-token", email: null, role: "admin" };
      }
      return verify(presented);
    },
    signIn: (email, password) => token("password", { email, password }),
    signUp,
    changePassword,
    refresh: (refreshToken) => token("refresh_token", { refresh_token: refreshToken }),
  };
}

/** A Supabase failure as an AuthError with a fixed message; GoTrue's own text is never shown. */
function supabaseError(error: unknown, fallback: string): AuthError {
  if (error instanceof UpstreamError && error.kind === "http" && error.status !== undefined) {
    if (error.status === 429) return new AuthError(429, "Too many attempts; try again later");
    if (rejectsServer(error)) return new AuthError(502, MISCONFIGURED);
    let parsed: z.infer<typeof SupabaseErrorBody> = {};
    try {
      parsed = SupabaseErrorBody.parse(JSON.parse(error.body ?? "{}"));
    } catch {
      // Unknown body: fall through to the generic message.
    }
    const known = KNOWN_ERRORS[parsed.error_code ?? String(parsed.code ?? "")];
    if (known) return new AuthError(known[0], known[1]);
    if (error.status < 500) return new AuthError(400, fallback);
  }
  return new AuthError(502, "Account service unavailable");
}

function sameSecret(a: string, b: string): boolean {
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(a), digest(b));
}
