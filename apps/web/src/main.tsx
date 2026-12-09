import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AgentDashboard from "./AgentDashboard.tsx";
import { useSession } from "./lib/session.ts";
import LoginPage from "./pages/LoginPage.tsx";
import "./index.css";

function App() {
  const session = useSession();
  // Keyed by user so signing in as someone else starts from a clean dashboard state.
  return session ? <AgentDashboard key={session.user.id} /> : <LoginPage />;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
