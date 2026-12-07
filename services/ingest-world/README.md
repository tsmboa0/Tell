# ingest-world

Reads every World transaction from Solana mainnet, decodes it, and writes trades, market events, wallets and wallet links to the databases. Market metadata (labels, rule text, settlement spec) is captured the first time each outcome mint is seen, because World closes mints after markets settle.

## Run

```bash
# from the repo root: databases must be up (pnpm infra:up) and .env must hold HELIUS_API_KEY
cd services/ingest-world
pnpm live                       # WebSocket + 30s sweep, runs until stopped
pnpm backfill -- --hours 24     # walk back 24h, then exit; resumable
pnpm test
```

## How it works

| Piece | File | What it does |
|---|---|---|
| Live feed | `src/sources.ts` `startLive` | `logsSubscribe` mentioning the World program. Fast, but WebSockets can drop messages. |
| Sweep | `src/sources.ts` `sweepOnce` | Every 30s, pages `getSignaturesForAddress` forward from the stored head, so nothing is missed |
| Backfill | `src/sources.ts` `backfill` | Pages backwards to a target time; the cursor is stored so it resumes after a restart |
| Pipeline | `src/pipeline.ts` | Deduplicates signatures, fetches each transaction (version 1 allowed), decodes it with `@tell/world-decoder`, resolves mints, batches writes |
| Registry | `src/registry.ts` | Mint → market (mint authority), label, side (Yes/Up = YES, No/Down = NO), rule text from `https://m.world.xyz/<mint>`, settlement spec for crypto up/down markets |
| RPC client | `src/rpc.ts` | Rate limit (35 req/s by default, under Helius Developer's 50), retries, credit meter |

## Where data goes

- ClickHouse: `world_fills`, `world_market_events`, `market_candles_1m` (materialized view), `rpc_usage`, `ingest_cursors`
- Postgres: `outcome_mints`, `markets`, `wallets`, `entity_links` (payer/recipient pairs)

## Credits

Each minute the service logs credits used and the projected monthly burn against `HELIUS_MONTHLY_CREDIT_BUDGET`, and writes usage to `rpc_usage`. It warns above 70%.

## Settings (env)

`RPC_MAX_RPS` (35), `RPC_CONCURRENCY` (8), `SWEEP_INTERVAL_MS` (30000), `HELIUS_MONTHLY_CREDIT_BUDGET` (10000000).
