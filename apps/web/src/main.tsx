import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AgentDashboard from "./AgentDashboard.tsx";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    <AgentDashboard />
  </StrictMode>,
);
