import { useSyncExternalStore } from "react";

export type Route = { page: "overview" } | { page: "users" } | { page: "table"; table: string };

/** Hash routes (#/users, #/t/investigations) so Caddy needs no rewrite rules and links survive. */
function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "users") return { page: "users" };
  if (parts[0] === "t" && parts[1]) return { page: "table", table: decodeURIComponent(parts[1]) };
  return { page: "overview" };
}

export function href(route: Route): string {
  if (route.page === "users") return "#/users";
  if (route.page === "table") return `#/t/${encodeURIComponent(route.table)}`;
  return "#/";
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (listener) => {
      window.addEventListener("hashchange", listener);
      return () => window.removeEventListener("hashchange", listener);
    },
    () => window.location.hash,
  );
  return parse(hash);
}
