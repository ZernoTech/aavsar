import { defineConfig } from "vite";

const local = {
  host: "127.0.0.1",
  strictPort: true,
  cors: false,
  proxy: {
    "/api/": "http://127.0.0.1:8082",
    "/owner.html": "http://127.0.0.1:8082",
  },
};
export default defineConfig({ server: local, preview: local });
