import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Login from "./Login.tsx";
import { useSession } from "./lib/session.ts";
import Shell from "./Shell.tsx";

function App() {
  const session = useSession();
  // Keyed by user so a different sign-in starts from clean state.
  return session ? <Shell key={session.user.id} /> : <Login />;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
