import { defineConfig } from "@playwright/test";
import path from "node:path";
export default defineConfig({
  testDir: ".", testMatch: ["canvas.spec.ts", "language.spec.ts"], workers: 1, timeout: 45_000,
  use: { baseURL: "http://127.0.0.1:5188", browserName: "chromium", screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: {
    // Fixture-only server: never initialize a developer's real auth project.
    env: { VITE_HEXCLAVE_PROJECT_ID: "", VITE_HEXCLAVE_PUBLISHABLE_CLIENT_KEY: "", VITE_API_URL: "" },
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5188 --strictPort",
    cwd: path.resolve(__dirname, "../../apps/web"),
    url: "http://127.0.0.1:5188/tests/canvas.html", reuseExistingServer: false,
  },
});
