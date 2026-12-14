import { realpathSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  // Use the same physical root as Rollup when launched via a Windows junction.
  root: realpathSync(import.meta.dirname),
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    proxy: {
      "/socket.io": { target: "http://127.0.0.1:3001", ws: true },
      "/binder/": "http://127.0.0.1:3001",
      "/api": "http://127.0.0.1:3001",
    },
  },
});
