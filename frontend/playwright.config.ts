import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:5174";
export default defineConfig({
  testDir: "./tests",
  workers: 2,
  timeout: 90_000,
  use: { baseURL, launchOptions: { channel: "msedge" } },
  webServer: {
    command: "npm run dev -- --config tests/vite.config.ts",
    url: baseURL,
    reuseExistingServer: false,
  },
});
