import { useSyncExternalStore } from "react";

/** The few paths the site has; anything else falls back to the landing page. */
export type Route = "landing" | "app" | "login" | "signup";

const PATHS: Record<Route, string> = {
  landing: "/",
  app: "/app",
  login: "/login",
  signup: "/signup",
};

function current(): Route {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const match = (Object.keys(PATHS) as Route[]).find((r) => PATHS[r] === path);
  return match ?? "landing";
}

const listeners = new Set<() => void>();
window.addEventListener("popstate", () => {
  for (const l of listeners) l();
});

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const url = PATHS[route];
  if (options.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.scrollTo(0, 0);
  for (const l of listeners) l();
}

/** Updates the address bar only, for a page that switches views itself (sign-in ↔ sign-up). */
export function replaceUrl(route: Route): void {
  window.history.replaceState(null, "", PATHS[route]);
}

export function useRoute(): Route {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, current);
}

export const hrefOf = (route: Route) => PATHS[route];
