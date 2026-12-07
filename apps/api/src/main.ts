// Tell API + web app in one small process: JSON under /api, the built web app (apps/web/dist) for everything else.
// Binds to 127.0.0.1; public access goes through a reverse proxy (docs/deploy.md).
import { warmWorldLinks } from "./world.js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { auth } from "./auth.js";
import { intel } from "./intel.js";
import { walletIntel } from "./walletIntel.js";
import { perpIntel } from "./perpIntel.js";
import { apiKeys } from "./apiKeys.js";
import { api } from "./routes.js";

const app = new Hono();
const webDist = join(dirname(fileURLToPath(import.meta.url)), "../../web/dist");

// Everything lives under /tell (BASE): nginx forwards https://<host>/tell/... unchanged. /api stays for local tools.
const BASE = "/tell";
app.use("/api/*", cors());
app.use(`${BASE}/api/*`, cors());
app.use("*", compress());
app.onError((err, c) => {
  console.error(`${c.req.method} ${c.req.path}: ${err.message}`);
  return c.json({ error: "internal error" }, 500);
});
app.route("/api/auth", auth);
app.route(`${BASE}/api/auth`, auth);
app.route("/api", intel);
app.route(`${BASE}/api`, intel);
app.route("/api", walletIntel);
app.route(`${BASE}/api`, walletIntel);
app.route("/api", perpIntel);
app.route(`${BASE}/api`, perpIntel);
app.route("/api", apiKeys);
app.route(`${BASE}/api`, apiKeys);
app.route("/api", api);
app.route(`${BASE}/api`, api);
app.get("/api/*", (c) => c.json({ error: "not found" }, 404));
app.get(`${BASE}/api/*`, (c) => c.json({ error: "not found" }, 404));
app.get("/", (c) => c.redirect(`${BASE}/`));
app.get(BASE, (c) => c.redirect(`${BASE}/`));

if (existsSync(webDist)) {
  const root = webDist.replace(process.cwd() + "/", "");
  const strip = (p: string) => p.slice(BASE.length) || "/";
  app.use(`${BASE}/assets/*`, serveStatic({ root, rewriteRequestPath: strip, onFound: (_p, c) => { c.header("Cache-Control", "public, max-age=31536000, immutable"); } }));
  app.use(`${BASE}/*`, serveStatic({ root, rewriteRequestPath: strip }));
  const index = readFileSync(join(webDist, "index.html"), "utf8");
  app.get(`${BASE}/*`, (c) => c.html(index));   // client-side routes
}

const port = Number(process.env.API_PORT || 8787);
serve({ fetch: app.fetch, port, hostname: process.env.API_HOST || "127.0.0.1" }, () =>
  console.log(`tell api on http://${process.env.API_HOST || "127.0.0.1"}:${port}${existsSync(webDist) ? " (serving web app)" : ""}`));

// World links for the busiest Polymarket markets, worked out in the background: pages and search read them from memory
const warmWorld = () => warmWorldLinks().then((r) => console.log(`world links: ${r.found} of ${r.checked} open Polymarket markets are on World (${Math.round(r.ms / 1000)}s)`))
  .catch((e) => console.warn(`world links: ${(e as Error).message}`));
setTimeout(warmWorld, 45_000); setInterval(warmWorld, 3600_000);
