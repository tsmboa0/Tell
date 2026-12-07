// API key management for the signed-in user. Needs a browser session (an API key can't mint or revoke keys).
//   GET    /me/api-keys        list (never the keys themselves)
//   POST   /me/api-keys        { name } -> the new key, shown this once
//   DELETE /me/api-keys/:id    revoke
// Keys look like tell_<32 url-safe chars>; only their sha256 is stored. Use: "Authorization: Bearer tell_...".
import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { forgetKey, sessionUser } from "./auth.js";
import { db, pgRows } from "./db.js";

export const apiKeys = new Hono();
const MAX_ACTIVE = 10;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

apiKeys.get("/me/api-keys", async (c) => {
  const user = await sessionUser(c); if (!user) return c.json({ error: "sign in" }, 401);
  const keys = await pgRows(`SELECT id, name, prefix, created_at, last_used_at, revoked_at FROM api_keys WHERE user_id = $1
    ORDER BY revoked_at IS NOT NULL, created_at DESC LIMIT 100`, [user.id]);
  return c.json({ keys, max_active: MAX_ACTIVE });
});

apiKeys.post("/me/api-keys", async (c) => {
  const user = await sessionUser(c); if (!user) return c.json({ error: "sign in" }, 401);
  if (!(c.req.header("content-type") ?? "").includes("application/json")) return c.json({ error: "expected JSON" }, 415);
  const body = await c.req.json<{ name?: unknown }>().catch(() => ({} as { name?: unknown }));
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  if (!name) return c.json({ error: "Give the key a name, so you can tell it apart later." }, 400);
  const [{ n }] = await pgRows<{ n: number }>("SELECT count(*)::int AS n FROM api_keys WHERE user_id = $1 AND revoked_at IS NULL", [user.id]) as [{ n: number }];
  if (n >= MAX_ACTIVE) return c.json({ error: `You can have ${MAX_ACTIVE} active keys. Revoke one first.` }, 400);
  const key = `tell_${randomBytes(24).toString("base64url")}`;
  const [row] = await pgRows(`INSERT INTO api_keys (user_id, name, prefix, key_hash) VALUES ($1, $2, $3, $4)
    RETURNING id, name, prefix, created_at, last_used_at, revoked_at`, [user.id, name, key.slice(0, 12), sha(key)]);
  return c.json({ key, record: row }, 201);
});

apiKeys.delete("/me/api-keys/:id", async (c) => {
  const user = await sessionUser(c); if (!user) return c.json({ error: "sign in" }, 401);
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "bad id" }, 400);
  const res = await db.query<{ key_hash: string }>("UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING key_hash", [id, user.id]);
  if (!res.rowCount) return c.json({ error: "not found" }, 404);
  forgetKey(res.rows[0]!.key_hash);   // stops working immediately, not after the cache expires
  return c.json({ ok: true });
});
