import { WORLD_PROGRAM } from "@tell/world-decoder";

function need(key: string): string {
  const v = process.env[key];
  if (!v) throw new Error(`Missing environment variable ${key}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const config = {
  // Read lazily so modules that only parse data (and their tests) don't need the key.
  get rpcUrl() { return `https://mainnet.helius-rpc.com/?api-key=${need("HELIUS_API_KEY")}`; },
  get wsUrl() { return `wss://mainnet.helius-rpc.com/?api-key=${need("HELIUS_API_KEY")}`; },
  worldProgram: process.env.WORLD_PROGRAM_ID || WORLD_PROGRAM,
  databaseUrl: process.env.DATABASE_URL || "postgres://tell:tell@localhost:5432/tell",
  clickhouse: {
    url: process.env.CLICKHOUSE_URL || "http://localhost:8123",
    username: process.env.CLICKHOUSE_USER || "tell",
    password: process.env.CLICKHOUSE_PASSWORD || "tell",
    database: process.env.CLICKHOUSE_DB || "tell",
  },
  /** Stay under Helius Developer's 50 req/s. */
  maxRps: Number(process.env.RPC_MAX_RPS || 35),
  concurrency: Number(process.env.RPC_CONCURRENCY || 8),
  monthlyCreditBudget: Number(process.env.HELIUS_MONTHLY_CREDIT_BUDGET || 10_000_000),
  sweepIntervalMs: Number(process.env.SWEEP_INTERVAL_MS || 30_000),
  metadataBaseUrl: "https://m.world.xyz",
};
