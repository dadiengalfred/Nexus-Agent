import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In production Caddy serves the panel and the API on one origin; dev mirrors that with a proxy.
export default defineConfig({
  plugins: [react()],
  server: {
    strictPort: true,
    proxy: { "/v1": process.env.ADMIN_API_TARGET ?? "http://127.0.0.1:4000" },
  },
});
