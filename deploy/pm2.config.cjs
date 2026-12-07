// pm2 processes for a single-server (non-Docker) deployment. docs/deploy.md
//   pm2 start deploy/pm2.config.cjs            start everything
//   pm2 start deploy/pm2.config.cjs --only intel
// Every app reads ../../.env via tsx --env-file. Memory caps keep Tell inside its budget on a shared server:
// pm2 restarts a process that grows past max_memory_restart. ClickHouse and Postgres run separately (clickhouse via
// pm2 in ~/tell/clickhouse, Postgres via pg_ctl in ~/tell/pgdata).
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const tsx = path.join(root, "node_modules/.bin/tsx");

const app = (name, service, args, mem, extra = {}) => ({
  name,
  cwd: path.join(root, "services", service),
  script: tsx,
  args: `--env-file=../../.env src/main.ts ${args}`,
  interpreter: "none",
  node_args: [],
  env: { NODE_OPTIONS: `--max-old-space-size=${Math.round(mem * 0.8)}`, LC_ALL: "C.UTF-8" },
  max_memory_restart: `${mem}M`,
  restart_delay: 5000,
  exp_backoff_restart_delay: 2000,
  merge_logs: true,
  time: true,
  ...extra,
});

module.exports = {
  apps: [
    // Cloudflare Tunnel for tellanalytics.xyz (deploy/scripts/cloudflare-tunnel.sh); about 30 MB
    { name: "tunnel", cwd: root, script: path.join(root, "deploy/scripts/cloudflare-tunnel.sh"), interpreter: "bash", max_memory_restart: "150M",
      restart_delay: 5000, exp_backoff_restart_delay: 2000, merge_logs: true, time: true },
    app("world-live", "ingest-world", "live", 400),
    // list every World signature (resumable, ~1 credit per 1,000), then resume the 60-day segment where it stopped
    // history may use more of the Helius Developer limit (50 req/s); live keeps the remainder
    // resumes from saved cursors; restarts after a crash (30s delay, backing off), but not after a clean finish (exit 0)
    { ...app("world-history", "ingest-world", "", 400, { autorestart: true, stop_exit_codes: [0], restart_delay: 30000, exp_backoff_restart_delay: 30000 }),
      env: { NODE_OPTIONS: "--max-old-space-size=320", LC_ALL: "C.UTF-8", RPC_MAX_RPS: "47", RPC_CONCURRENCY: "16" },
      script: "bash", args: `-c "${tsx} --env-file=../../.env src/main.ts history --days 60 --credit-cap 2500000"` },
    app("intel", "intel", "loop", 600),
    app("poly-live", "ingest-polymarket", "live --venue polymarket", 300),
    app("signals", "signals", "live", 400),
    app("perps-velocity", "ingest-perps", "velocity-live", 250),
    app("perps-phoenix", "ingest-perps", "phoenix-live", 300),
    { ...app("perps-jupiter", "ingest-perps", "jupiter-live", 300), env: { NODE_OPTIONS: "--max-old-space-size=240", LC_ALL: "C.UTF-8", JUP_RPS: "4" } },
    // read-only API + the built web app (apps/web/dist), localhost only; public access via a reverse proxy
    { ...app("api", "../apps/api", "", 300), env: { NODE_OPTIONS: "--max-old-space-size=240", LC_ALL: "C.UTF-8", API_PORT: "8790", API_HOST: "127.0.0.1" } },
    // download trades >= $10 for synced event markets, biggest first; resumable per market; pauses below 8 GB free disk
    { ...app("poly-history", "ingest-polymarket", "", 400, { autorestart: false }),
      script: "bash", args: `-c "${tsx} --env-file=../../.env src/main.ts history --min-trade 10 --min-volume 50000"` },
    // (the one-off market sync, `markets --months 12 --min-volume 50000`, finished on 2026-12-06; poly-live adds new markets)
  ],
};
