# Deployment

Tell runs on **one shared VPS** (a shared Hetzner server, set up 2026-12-06), as user `devuser`, with **no Docker and no root**. Everything lives in `/home/devuser/tell`. The friend's own apps on the server (Next.js, MongoDB, his Postgres on 5432, Redis) are untouched.

## Layout on the server

| Path | What |
|---|---|
| `~/tell/app` | The code, uploaded from the Mac with rsync. `.env` lives here (mode 600). |
| `~/tell/bin/clickhouse` | ClickHouse single binary (run by pm2 as `clickhouse`) |
| `~/tell/clickhouse/` | ClickHouse config (`config.xml`, `users.xml`), data and logs. Listens on **127.0.0.1:8124** (HTTP) and **:9100** (native), memory capped at ~1.6 GB |
| `~/tell/pgdata` | Tell's own Postgres 16 cluster on **127.0.0.1:5433**, started with `pg_ctl` (shared_buffers 128 MB) |
| `~/tell/.pgpass_tell`, `~/tell/.chpass_tell` | Generated database passwords (mode 600, never leave the server) |
| `~/tell/scripts/on-boot.sh` | Run by cron `@reboot`: starts Postgres, then `pm2 resurrect` |
| `~/tell/scripts/backup.sh` | Cron, 03:15 daily: Postgres dump to `~/tell/backups`, keeps 3 days |
| `~/.pm2/logs/` | Process logs |

## Processes (`deploy/pm2.config.cjs`)

| Process | What it does | Memory cap |
|---|---|---|
| `clickhouse` | Database | ~1.6 GB (its own config) |
| `world-live` | World live feed + 30s gap sweep + reconciliation | 400 MB |
| `world-history` | Lists every World signature, then resumes the 60-day segment (credit cap 2.5M). Stops when done | 400 MB |
| `intel` | Positions, skill, lean, entities and families every 5 minutes | 600 MB |
| `poly-live` | Polymarket global trade feed every 3s; resolution checks on ended markets every 5 minutes | 300 MB |
| `poly-history` | Syncs event markets (12 months, ≥ $50k), then downloads their trades ≥ $10. Stops when done | 400 MB |

pm2 restarts a process that crashes or grows past its cap. Total Tell footprint is about 3 GB at most.

## Day-to-day (from the Mac)

```bash
scripts/server.sh status            # processes, memory, disk, latest progress
scripts/server.sh logs world-live   # follow a log
scripts/server.sh deploy            # upload code, install, migrate, reload
scripts/server.sh restart intel
scripts/server.sh ssh
```

SSH uses the dedicated key `~/.ssh/tell_deploy_ed25519` (public key added to `devuser` by the server owner). Revoking access = removing that one line from `~devuser/.ssh/authorized_keys`.

## Schema changes

Add a numbered file to `packages/db/postgres/` or `packages/db/clickhouse/`; `deploy` runs `packages/db/migrate.ts`, which applies new files once (recorded in `schema_migrations`, serialised with an advisory lock).

## Migration from the Mac (2026-12-06)

- **What moved:** Postgres (data-only dump, 65 MB gzipped) and ClickHouse tables (`world_fills`, `world_market_events`, `world_price_posts`, `ingest_cursors`, `rpc_usage`, `poly_trades`), about 118 MB in total. Row counts matched exactly.
- **What was rebuilt instead of moved:**
  - World signatures, re-listed on the server (~6k credits)
  - `market_candles_1m`, rebuilt from fills by its materialized view
  - positions, rebuilt by intel
  - Polymarket market metadata, re-synced for free
- **Local Mac processes were stopped before the dump,** so Helius credits are never spent twice. The local Docker databases remain as a cold copy.

## Known gaps

- **Reboots rely on cron `@reboot`** (no root, so no systemd unit). The server owner could also run `loginctl enable-linger devuser`.
- **Backups are on the same server.** Add off-site copies (Cloudflare R2) once losing data would really hurt.
- **The Railway project "tell"** (Postgres + ClickHouse service) was created during an earlier attempt. Delete it if unused, so it stops billing.


## 2026-12-06 additions

- **pm2 `api`:** the read-only API + web app on `127.0.0.1:8790` (docs/web.md). `scripts/server.sh open` tunnels it to your Mac.
- **`deploy [process]`:** builds the web app locally first, then reloads only the named process (history jobs aren't bounced).
- **ClickHouse memory (`~/tell/clickhouse/config.xml`):**
  - `max_server_memory_usage` raised 1.6 → 2.0 GB
  - `memory_worker_correct_memory_tracker=1`
  - mark cache 256 → 128 MB

  The market dictionary (`markets_dict`) now uses `COMPLEX_KEY_HASHED_ARRAY` (235 → 136 MB). Before this, the tracker hit the cap: the dictionary stopped refreshing, and world-history saw transient MEMORY_LIMIT_EXCEEDED (retried, no data lost). Backup of the old config: `config.xml.bak-*`.

## Public URL (nginx, shared with the friend's sites)

- **URL:** `https://<server-hostname>/tell/`. The block was added to `/etc/nginx/sites-available/<server-hostname>` (file owned by devuser): `location /tell/ → proxy_pass http://localhost:8790` (the prefix is passed through) and `location = /tell → 301 /tell/`. Backup: `~/tell/backups/nginx-static.*.bak`.
- **Reload needs root.** The friend runs `sudo nginx -t && sudo systemctl reload nginx`. As devuser, `nginx -t` always fails on certificate permissions; that isn't a syntax error.
- **Where the app lives:** under `/tell` (Vite `base`, router basename, API also mounted at `/tell/api`); `/` redirects to `/tell/`.
- **Polymarket history (pm2 `poly-history`):** now runs `history` only (the market sync finished). It pauses when free disk < `MIN_FREE_DISK_GB` (default 8), and its inserts use `async_insert`. All big tables have `old_parts_lifetime = 60`, so merged-away parts are deleted after 1 minute, not 8; 3.7 GB of them had piled up.

## 2026-12-06 night: memory and reliability fixes

- **Root cause of the "memory limit exceeded" errors:** ClickHouse's memory worker corrected its tracker from the **cgroup**. Under the shared devuser session, that cgroup includes every devuser process (Tell's Node services, Postgres, the friend's apps), so ClickHouse counted their memory as its own and hit its 2 GB cap with ~0.6 GB actually resident.
  - **Fix:** `<memory_worker_use_cgroup>0</memory_worker_use_cgroup>` in `~/tell/clickhouse/config.xml` (track its own RSS).
  - **Also:** per-query cap 750 MB; GROUP BY and sort spill to disk past 350 MB (`users.xml`).
- **Inserts:** ingest-world `insertRows` and the poly-history insert retry transient ClickHouse errors (memory, too many parts, timeouts, restarts) instead of crashing.
- **pm2 `world-history`:** `autorestart: true` + `stop_exit_codes: [0]`, so it restarts after a crash but not after a clean finish. It runs at 47 req/s and concurrency 16.
- **`poly_trades_by_wallet`:** Polymarket trades sorted by wallet (MV-fed). Backfilled month by month with `deploy/scripts/backfill-poly-wallets.sh`, which is resumable. Wallet pages went from 21 s to 3 s.
- **Backtest:**
  - `deploy/scripts/backtest-overnight.sh` runs two workers (`--part i/2`, shared `--run-id`) with retries, then writes `~/tell/logs/backtest-results.txt`.
  - "Usual large trade" = 90th percentile of the prior 7 full days, merged from per-day t-digest states (the exact rolling window was O(trades × window)).
