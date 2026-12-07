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

// Where the web app lives: "/tell" (the default: nginx forwards https://<host>/tell/... unchanged) or the root ("") on a
// domain of its own. To move to a domain, set TELL_BASE=/ and TELL_PUBLIC_ORIGIN=https://<domain> in the server .env and
// build the web app with the same TELL_BASE (scripts/server.sh reads it from .env.deploy). Old /tell/... pages then
// redirect to the same page on the domain; /tell/api keeps answering so nothing in flight breaks.
const BASE = (process.env.TELL_BASE ?? "/tell").replace(/\/+$/, "");
const ORIGIN = (process.env.TELL_PUBLIC_ORIGIN ?? "").replace(/\/+$/, "");
const API_PREFIXES = [...new Set(["/api", "/tell/api", `${BASE}/api`])];
for (const p of API_PREFIXES) app.use(`${p}/*`, cors());
app.use("*", compress());
app.onError((err, c) => {
  console.error(`${c.req.method} ${c.req.path}: ${err.message}`);
  return c.json({ error: "internal error" }, 500);
});
for (const p of API_PREFIXES) {
  app.route(`${p}/auth`, auth);
  app.route(p, intel); app.route(p, walletIntel); app.route(p, perpIntel); app.route(p, apiKeys); app.route(p, api);
  app.get(`${p}/*`, (c) => c.json({ error: "not found" }, 404));
}
if (BASE) {
  app.get("/", (c) => c.redirect(`${BASE}/`));
  app.get(BASE, (c) => c.redirect(`${BASE}/`));
} else {
  // the app moved to the root of its own domain: old /tell/... pages go to the same page there
  const moved = (c: { req: { url: string }; redirect: (u: string, s: 301) => Response }) => {
    const u = new URL(c.req.url); return c.redirect(`${ORIGIN}${u.pathname.replace(/^\/tell/, "") || "/"}${u.search}`, 301);
  };
  app.get("/tell", moved); app.get("/tell/*", moved);
}

if (existsSync(webDist)) {
  const root = webDist.replace(process.cwd() + "/", "");
  const strip = (p: string) => (BASE ? p.slice(BASE.length) : p) || "/";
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
