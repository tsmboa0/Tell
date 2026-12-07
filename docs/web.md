# Web app and API

- **`apps/api`:** read-only JSON API (Hono, about 60 MB of RAM). It also serves the built web app. Runs as the pm2 process `api` on `127.0.0.1:8790` on the server.
- **`apps/web`:** Vite + React + Tailwind v4 single-page app. It is built on the Mac by `scripts/server.sh deploy` and shipped as static files.

**Deviation from PLAN.md §8:** the plan said Next.js. We use one small process (API + static SPA) instead of a Next.js server, saving 200–400 MB on the shared box. The user experience is the same; server-side rendering of public signal pages can come later if SEO needs it.

## Open it

`scripts/server.sh open` opens an SSH tunnel; then browse to http://localhost:8790. Nothing is public yet.

Making it public needs:
- a domain
- a reverse-proxy rule on the friend's web server (ports 80/443 are his) pointing at `127.0.0.1:8790`

## Develop locally against live data

1. `scripts/tunnel.sh` forwards the server's Postgres to 15433 and ClickHouse to 18124.
2. In `apps/api`, run `pnpm dev:server` (uses `.env.server-tunnel`, git-ignored, never printed).
3. In `apps/web`, run `pnpm dev`; Vite proxies `/api` to 8787.

## Endpoints (`/api`)

| Path | What |
|---|---|
| `status` | data freshness per venue, signal and ledger counts |
| `pulse` | 24h venue stats, hourly volume, categories, movers (excluding settling markets), big-trade tape, signals, divergence, treemap data (30s cache) |
| `flows?hours&crypto` | The Current: wallet tiers (top-skill ≥ 0.9, skilled ≥ 0.75, fresh = first trade < 48h once a venue has 7+ days of history, crowd) → top 10 markets + other, split by side (20s cache) |
| `signals?venue&type&min_score&market&wallet&before&limit` | signal feed with grades |
| `signals/:id` | signal + payload + ledger proof + price path ±24h + wallet summary + related |
| `markets?venue&status&category&q&limit` | ranked by 24h volume (status/category filtered through the ClickHouse dictionary) |
| `markets/:id` (+ `/candles`, `/trades`, `/holders`) | market detail, auto-interval YES candles with YES/NO flow, trades with skill, net holders |
| `wallets/:address` | scores, Solana profile, funding trail, entities, positions, trades, signals, daily volume |
| `entities/:id`, `leaderboard?segment`, `ledger/batches`, `ledger/stats`, `search?q` | as named |

## Pages and visuals

| Page | Visuals |
|---|---|
| Pulse | venue strip; **The Current** (Sankey + canvas particles, square-root widths, teal = market with a signal); Live Brief / big-trade tape; **Market Heat** treemap (price move or big-trade share); movers; **Tug of War**; **Receipts Wall** |
| Signal | sentence, score breakdown bars, price path with marker, who placed it, **Prove it**: in-browser verification (sha256 of the canonical payload → Merkle proof → memo in the Solana transaction via a public RPC) |
| Market | **Trade-Bubble price chart** (bubbles = trades, teal ring = top-10% wallet, signal markers, YES/NO flow bars, crosshair), holder circle-pack on one scale, holders, trades, signals, rules |
| Wallet | identity glyph with skill ring, track record by segment, funding trail, open/resolved positions, trades, signals |
| Signals, Markets, Leaderboard, Ledger | filterable tables and feeds |

Every chart has a takeaway headline and a "how to read it" hint; The Current has a table view. ⌘K or `/` opens search. Dark/light themes come from PLAN.md §20 tokens. `prefers-reduced-motion` stops the particles.

**The identity glyph is identity only:** a deterministic shape from the address, plus a skill ring. The full Wallet DNA (§22.8) needs `wallets.dna` features, not built yet.

## Accounts and sign-in (apps/api/src/auth.ts, apps/web/src/lib/auth.ts, lib/wallets.ts)

These are our own accounts in Postgres (migration 010: `user_identities`, `sessions`, `auth_nonces`). There is no third-party auth provider.

- **Google:** our own button opens Google's popup (an OAuth token client with scope `openid email profile`). The server checks the token was issued to our client (`tokeninfo` aud/azp), then reads the profile from `userinfo`. Needs `GOOGLE_CLIENT_ID` in the server `.env`; no client secret is used.
- **Wallets:** the server issues a one-time message (`/auth/nonce`, valid 10 minutes, single use) and the wallet signs it.
  - **Solana:** Phantom, Solflare, Backpack and others via the Wallet Standard (`solana:signMessage`), verified with ed25519 (tweetnacl).
  - **EVM:** MetaMask and others via EIP-6963 (`personal_sign`), verified with viem.
- **Linking:** an identity verified while signed in is attached to the same user (e.g. connect a wallet after Google). An identity owned by another user is refused (409).
- **Sessions:** a random 32-byte token in the `tell_session` httpOnly cookie (Secure on https, SameSite=Lax), 30 days. Only its sha256 is stored.
- **Endpoints:** `/api/auth/{config,me,google,nonce,wallet,logout}`. The end-to-end test is `apps/api/scripts/auth-smoke.ts <base-url>`; it signs in with fresh Solana and EVM keys and checks replay and forgery are rejected.
