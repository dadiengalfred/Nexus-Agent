import { type AdminMe, AdminPageQuery, type ApiError } from "@repo/contracts";
import type { AdminStore } from "@repo/db";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { AuthGate } from "./auth.ts";

export interface AdminRouteDeps {
  store: Pick<AdminStore, "overview" | "users" | "page">;
  /** Lowercased emails allowed in; empty means nobody. */
  adminEmails: readonly string[];
  now: () => number;
}

/**
 * Internal admin panel: read-only database views. The app-wide gate already requires a session;
 * this adds an email allowlist, because every self-signup gets the `admin` role.
 */
export function registerAdminRoutes(app: FastifyInstance, auth: AuthGate, deps: AdminRouteDeps) {
  const allowed = new Set(deps.adminEmails);

  app.register(async (scope) => {
    scope.addHook("preHandler", async (request, reply) => {
      const user = await auth.authenticate(request.headers.authorization);
      if (!user) return deny(reply, 401, "unauthorized", "Sign in to use the admin panel");
      if (!user.email || !allowed.has(user.email.toLowerCase())) {
        return deny(reply, 403, "forbidden", "This account cannot open the admin panel");
      }
    });

    scope.get("/v1/admin/me", async (request) => {
      const user = await auth.authenticate(request.headers.authorization);
      const body: AdminMe = { email: user?.email ?? "" };
      return body;
    });

    scope.get("/v1/admin/overview", async () => deps.store.overview(new Date(deps.now())));

    scope.get("/v1/admin/users", async () => deps.store.users());

    scope.get<{ Params: { table: string } }>("/v1/admin/tables/:table", async (request, reply) => {
      const query = AdminPageQuery.safeParse(request.query);
      if (!query.success) return deny(reply, 400, "bad_request", "Invalid limit or offset");
      const page = await deps.store.page(request.params.table, query.data.limit, query.data.offset);
      if (!page) return deny(reply, 404, "not_found", "No such table in the admin panel");
      return page;
    });
  });
}

function deny(reply: FastifyReply, status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return reply.status(status).send(body);
}
