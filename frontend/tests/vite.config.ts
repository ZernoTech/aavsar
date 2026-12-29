import { defineConfig } from "vite";

// Neither test server proxies unmocked calls to the owner's database.
const isolated = { host: "127.0.0.1", port: 5174, strictPort: true, cors: false };
export default defineConfig({
  cacheDir: "node_modules/.vite-test",
  server: isolated,
  preview: isolated,
});
