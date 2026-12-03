import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  envDir: "../..",
  envPrefix: ["VITE_", "Google_"],
  // VITE_API_URL defaults to empty so the SPA uses same-origin + Vite proxy in dev.
  server: {
    proxy: {
      "/api": { target: "http://localhost:4000", changeOrigin: true },
      "/mcp": { target: "http://localhost:4000", changeOrigin: true },
      "/health": { target: "http://localhost:4000", changeOrigin: true }
    }
  }
});
