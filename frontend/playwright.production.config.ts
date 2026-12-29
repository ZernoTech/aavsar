import { defineConfig } from "@playwright/test";
import defaults from "./playwright.config";

export default defineConfig({
  ...defaults,
  webServer: {
    command: "npm run preview -- --config tests/vite.config.ts",
    url: defaults.use!.baseURL!,
    reuseExistingServer: false,
  },
});
