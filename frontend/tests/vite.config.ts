import { defineConfig } from "vite";

// No development API proxy. Unmocked calls must never reach the owner's database.
export default defineConfig({
  cacheDir: "node_modules/.vite-test",
  server: { host: "127.0.0.1", port: 5174, strictPort: true, cors: false },
});
