import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Served under /tell/ (nginx on the shared server proxies https://<host>/tell/ to the API process, prefix kept)
export default defineConfig({
  // "/tell/" behind the shared nginx; "/" on a domain of its own (TELL_BASE, see apps/api/src/main.ts)
  base: `${(process.env.TELL_BASE ?? "/tell").replace(/\/+$/, "")}/`,
  plugins: [react(), tailwind()],
  server: { port: 5173, proxy: { "/tell/api": "http://127.0.0.1:8787" } },
  build: { sourcemap: false, chunkSizeWarningLimit: 900 },
});
