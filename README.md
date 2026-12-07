# Tell

On-chain intelligence for prediction markets and perps on Solana. **Every market has a tell.**

The full product and build plan is in [PLAN.md](PLAN.md).

## Getting started

Requirements: Node 22+, pnpm 10, Docker, Rust (stable), Python 3.11+ with uv.

```bash
cp .env.example .env        # then fill in HELIUS_API_KEY and the other values
pnpm install
pnpm infra:up               # Postgres, ClickHouse, Redis
pnpm dev
```

## Layout

| Folder | What lives there |
|---|---|
| `apps/web` | Next.js app: Pulse, Radar, market and wallet pages, visuals |
| `apps/api` | REST, WebSocket and webhook API |
| `services/*` | Ingestion, decoding, enrichment, scoring, ledger, grading, ML |
| `packages/schemas` | Shared data contracts (source of truth) |
| `packages/db` | Postgres and ClickHouse migrations |
| `infra` | Local Docker services |
| `fixtures` | Hand-checked transactions and recorded replays for tests |

## Notes

- Signal-ledger commits go to **Solana devnet** for now. All market data is mainnet.
- Never commit `.env` or any keypair file.
