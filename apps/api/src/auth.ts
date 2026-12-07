// Accounts and sessions (no third-party auth provider).
//
//   GET  /auth/config            public config for the sign-in modal (Google client id)
//   GET  /auth/me                the signed-in user, or null
//   POST /auth/google            { access_token } from Google's popup -> verified with Google -> session cookie
//   POST /auth/nonce             { address, chain } -> a one-time message for the wallet to sign
//   POST /auth/wallet            { address, chain, message, signature } -> verified signature -> session cookie
//   POST /auth/logout
//
// A wallet verified while already signed in (e.g. after Google) is attached to the same account.
// Sessions: random 32-byte token in an httpOnly cookie; only its sha256 is stored. 30 days.
import { createHash, randomBytes } from "node:crypto";
import bs58 from "bs58";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import nacl from "tweetnacl";
import { verifyMessage } from "viem";
import { db, pgRows } from "./db.js";

export const auth = new Hono();

const COOKIE = "tell_session";
const SESSION_DAYS = 30;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

interface User { id: string; name: string | null; email: string | null; avatar_url: string | null; plan: string; identities: Array<{ kind: string; subject: string }> }

async function userById(id: string): Promise<User | null> {
  const [u] = await pgRows<Omit<User, "identities">>("SELECT id, name, email, avatar_url, plan FROM users WHERE id = $1", [id]);
  if (!u) return null;
  const identities = await pgRows<{ kind: string; subject: string }>("SELECT kind, subject FROM user_identities WHERE user_id = $1 ORDER BY created_at", [id]);
  return { ...u, identities };
}

/** The user behind this request's browser session (cookie), or null. Key management requires this. */
export async function sessionUser(c: Context): Promise<User | null> {
  const token = getCookie(c, COOKIE); if (!token) return null;
  const [s] = await pgRows<{ user_id: string }>("SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()", [sha(token)]);
  return s ? userById(s.user_id) : null;
}

// API keys: "Authorization: Bearer tell_..." (or "x-api-key") authenticates like a session for reading data.
const keyCache = new Map<string, { id: string; user_id: string; at: number }>();
let lastUsedWrite = new Map<string, number>();
export const forgetKey = (hash: string) => keyCache.delete(hash);
async function keyUser(c: Context): Promise<User | null> {
  const auth = c.req.header("authorization"); const raw = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : c.req.header("x-api-key")?.trim();
  if (!raw || !raw.startsWith("tell_") || raw.length > 80) return null;
  const h = sha(raw); let k = keyCache.get(h);
  if (!k || Date.now() - k.at > 60_000) {
    const [row] = await pgRows<{ id: string; user_id: string }>("SELECT id, user_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL", [h]);
    if (!row) { keyCache.delete(h); return null; }
    k = { ...row, at: Date.now() }; keyCache.set(h, k);
  }
  if (Date.now() - (lastUsedWrite.get(k.id) ?? 0) > 60_000) {   // note usage at most once a minute per key
    lastUsedWrite.set(k.id, Date.now()); if (lastUsedWrite.size > 5000) lastUsedWrite = new Map();
    void db.query("UPDATE api_keys SET last_used_at = now() WHERE id = $1", [k.id]).catch(() => {});
  }
  return userById(k.user_id);
}

/** The signed-in user for this request (browser session or API key), or null. */
export async function currentUser(c: Context): Promise<User | null> {
  return (await sessionUser(c)) ?? (await keyUser(c));
}

async function startSession(c: Context, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query("INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES ($1, $2, now() + make_interval(days => $3), $4)",
    [sha(token), userId, SESSION_DAYS, (c.req.header("user-agent") ?? "").slice(0, 200)]);
  await db.query("UPDATE users SET last_seen = now() WHERE id = $1", [userId]);
  const secure = new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";
  setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
}

/**
 * Find or create the user behind an identity. If a session already exists, attach the identity to that user
 * (connecting a wallet to a Google account); an identity already owned by someone else is refused.
 */
async function resolveUser(c: Context, kind: string, subject: string, profile: { email?: string | null; name?: string | null; avatar?: string | null }) {
  const current = await sessionUser(c);   // linking an identity needs a real browser session, never just an API key
  const [owner] = await pgRows<{ user_id: string }>("SELECT user_id FROM user_identities WHERE kind = $1 AND subject = $2", [kind, subject]);
  if (owner) {
    if (current && current.id !== owner.user_id) throw new HttpError(409, "This sign-in is already linked to another Tell account.");
    await db.query("UPDATE user_identities SET last_used = now() WHERE kind = $1 AND subject = $2", [kind, subject]);
    return owner.user_id;
  }
  let userId = current?.id;
  if (!userId) {
    const [u] = await pgRows<{ id: string }>(
      `INSERT INTO users (email, name, avatar_url, wallet) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET name = coalesce(users.name, EXCLUDED.name) RETURNING id`,
      [profile.email ?? null, profile.name ?? null, profile.avatar ?? null, kind === "google" ? null : subject]);
    userId = u!.id;
  } else {
    await db.query("UPDATE users SET email = coalesce(email, $2), name = coalesce(name, $3), avatar_url = coalesce(avatar_url, $4), wallet = coalesce(wallet, $5) WHERE id = $1",
      [userId, profile.email ?? null, profile.name ?? null, profile.avatar ?? null, kind === "google" ? null : subject]);
  }
  await db.query("INSERT INTO user_identities (user_id, kind, subject, email, last_used) VALUES ($1, $2, $3, $4, now())", [userId, kind, subject, profile.email ?? null]);
  return userId;
}

class HttpError extends Error { constructor(public status: 400 | 401 | 409 | 503, message: string) { super(message); } }
const fail = (c: Context, e: unknown) => {
  if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
  console.error("auth:", (e as Error).message);
  return c.json({ error: "Sign-in failed. Please try again." }, 500);
};

auth.get("/config", (c) => c.json({ google_client_id: GOOGLE_CLIENT_ID || null }));

auth.get("/me", async (c) => c.json({ user: await currentUser(c) }));

auth.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [sha(token)]);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

// ---------- Google ----------
// The browser gets an access token from Google's popup (our own button). We check the token was issued to OUR client
// (tokeninfo audience), then read the profile.
auth.post("/google", async (c) => {
  try {
    if (!GOOGLE_CLIENT_ID) throw new HttpError(503, "Google sign-in isn't configured yet.");
    const { access_token } = await c.req.json<{ access_token?: string }>();
    if (!access_token || access_token.length > 4096) throw new HttpError(400, "Missing Google token.");
    const info = await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(access_token)}`)).json() as { aud?: string; azp?: string; error?: string };
    if (info.error || (info.aud !== GOOGLE_CLIENT_ID && info.azp !== GOOGLE_CLIENT_ID)) throw new HttpError(401, "Google token wasn't issued for Tell.");
    const p = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${access_token}` } })).json() as
      { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
    if (!p.sub) throw new HttpError(401, "Couldn't read your Google profile.");
    const userId = await resolveUser(c, "google", p.sub, { email: p.email_verified ? p.email : null, name: p.name, avatar: p.picture });
    await startSession(c, userId);
    return c.json({ user: await userById(userId) });
  } catch (e) { return fail(c, e); }
});

// ---------- Wallets ----------
const isSolana = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
const isEvm = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

auth.post("/nonce", async (c) => {
  try {
    const { address, chain } = await c.req.json<{ address?: string; chain?: string }>();
    if (!address || (chain !== "solana" && chain !== "evm") || (chain === "solana" ? !isSolana(address) : !isEvm(address))) throw new HttpError(400, "That doesn't look like a wallet address.");
    const nonce = randomBytes(16).toString("hex");
    const host = c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "tell";
    const message = [
      `${host} wants you to sign in to Tell with your ${chain === "solana" ? "Solana" : "Ethereum"} account:`, address, "",
      "Sign in to Tell. This request will not trigger a transaction or cost any fees.", "",
      `Nonce: ${nonce}`, `Issued At: ${new Date().toISOString()}`,
    ].join("\n");
    await db.query("INSERT INTO auth_nonces (nonce, address, chain, message) VALUES ($1, $2, $3, $4)", [nonce, chain === "evm" ? address.toLowerCase() : address, chain, message]);
    await db.query("DELETE FROM auth_nonces WHERE created_at < now() - interval '1 day'");
    return c.json({ message });
  } catch (e) { return fail(c, e); }
});

auth.post("/wallet", async (c) => {
  try {
    const { address, chain, message, signature } = await c.req.json<{ address?: string; chain?: string; message?: string; signature?: string }>();
    if (!address || !message || !signature || (chain !== "solana" && chain !== "evm")) throw new HttpError(400, "Missing signature.");
    const nonce = /Nonce: ([0-9a-f]{32})/.exec(message)?.[1];
    const subject = chain === "evm" ? address.toLowerCase() : address;
    // the message must be exactly the one we issued, for this address, unused and fresh
    const used = await db.query(
      `UPDATE auth_nonces SET used_at = now() WHERE nonce = $1 AND address = $2 AND chain = $3 AND message = $4
         AND used_at IS NULL AND created_at > now() - interval '10 minutes' RETURNING nonce`, [nonce ?? "", subject, chain, message]);
    if (!used.rowCount) throw new HttpError(401, "This sign-in request expired. Please try again.");
    let ok = false;
    if (chain === "solana") {
      const sig = /^[0-9a-f]+$/i.test(signature) && signature.length === 128 ? Buffer.from(signature, "hex") : bs58.decode(signature);
      ok = nacl.sign.detached.verify(new TextEncoder().encode(message), sig, bs58.decode(address));
    } else {
      ok = await verifyMessage({ address: address as `0x${string}`, message, signature: signature as `0x${string}` });
    }
    if (!ok) throw new HttpError(401, "The signature didn't match this wallet.");
    const userId = await resolveUser(c, chain, subject, {});
    await startSession(c, userId);
    return c.json({ user: await userById(userId) });
  } catch (e) { return fail(c, e); }
});
