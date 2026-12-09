import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import AgentDashboard from "./AgentDashboard.tsx";
import { navigate, useRoute } from "./lib/route.ts";
import { useSession } from "./lib/session.ts";
import LoginPage from "./pages/LoginPage.tsx";
import LandingPage from "./pages/landing/LandingPage.tsx";
import "./index.css";

function App() {
  const session = useSession();
  const route = useRoute();
  const authRoute = route === "login" || route === "signup";

  useEffect(() => {
    // Signed in on a sign-in URL: move to the dashboard so refresh and back behave.
    if (session && authRoute) navigate("app", { replace: true });
  }, [session, authRoute]);

  if (route === "landing") return <LandingPage />;
  // Keyed by user so signing in as someone else starts from a clean dashboard state.
  if (session) return <AgentDashboard key={session.user.id} />;
  return <LoginPage initialMode={route === "signup" ? "signup" : "signin"} />;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
