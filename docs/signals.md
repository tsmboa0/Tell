# Signal engine

Code: `services/signals` (`score.ts` pure scoring and sentences, `features.ts` as-of features, `backtest.ts`, `live.ts`). Runs on the server as the pm2 process `signals`. Plan: PLAN.md §12–13.

## Signal types live today

| Type | Venues | Fires when |
|---|---|---|
| `unusual_flow` | World, Polymarket | Unusual-flow score ≥ **50** on a single buy (placeholder; to be set from the event-market backtest) |
| `fresh_wallet_large_bet` | World, Polymarket | Wallet < 24h old (Solana age when known, else first seen on the venue), trade ≥ the market's usual large trade **and** ≥ $100 (World) / $1,000 (Polymarket) |
| `smart_money_move` | World (Polymarket once skill covers it) | A proven event-market wallet (top 10% skill, 10+ resolved markets, positive edge) buys at least the market's usual large trade. Not crypto price markets |
| `cluster_accumulation` | World | 2+ wallets of one entity bought the same outcome in the same market within 6h |
| `smart_crowd_divergence` | World (Polymarket once skill covers it) | Skilled wallets' lean differs from the price by ≥ 15¢, with ≥ 3 skilled wallets; once per market per 6h |

Each signal row (`signals` in Postgres) has:
- the exact canonical `payload` its hash was computed from, so anyone can re-hash it (the web app's "Verify in my browser" does)
- a plain-English `sentence`
- every scoring component in `reasons`
- a `payload_hash` (sha256 of canonical JSON, ready for the ledger)
- `public_at` = fired + 15 minutes (the free-tier delay)

**Dedupe:** the same type, market and wallet within 30 minutes fires once. World wallets behind a signal are queued for a funding lookup (priority 1).

**Excluded markets:** crypto price markets (World up/down, Polymarket price ladders) are excluded from `unusual_flow` and `fresh_wallet_large_bet`; see the backtest below.

## Unusual-flow score (`score.ts`)

| Component | Max | Calculation |
|---|---|---|
| size | 25 | `25 × log10(1 + usd / ref) × (1 − price)`; `ref` = the market's 90th-percentile trade over the prior 7 days, floored at $25 (World) / $200 (Polymarket) |
| fresh | 20 | Wallet < 24h: 20; < 7 days: 10 |
| character | 20 | **Out of character:** the trade vs the wallet's own median buy (last 50 buys in the prior 30 days, needs 5+): ≥ 10x: 20; ≥ 5x: 14; ≥ 3x: 8. This lets established wallets acting on information score, not just burners. Fresh and character are near-exclusive (a fresh wallet has no history) |
| funding | 25 | Funded within 6h by a wallet with skill percentile ≥ 0.9: 25; ≥ 0.75: 15; any: 5. World only, live only |
| knowable | 15 | `15 × knowability(category)`: awards 0.9, politics 0.6, sports 0.5, other 0.5, economics 0.4, crypto 0.1 |
| news | 15 | **Disabled**, always 0 and shown as "not checked yet", until the news matcher exists |
| timing | 10 | `10 × (1 − hours_to_end / 72)` within 72h of the end |

While news is off, the effective maximum is about 85.

**Why `character` was added (2026-12-06):** without it, a non-fresh wallet with no skilled funder topped out around 43 (size 25 + knowable ~8 + timing 10), so a 55 threshold could only fire on fresh wallets. Existing wallets with inside information are now caught three ways:
- the character component
- `smart_money_move` (repeat winners)
- later, the ML informed-flow model

**History limit in backtests:** the backtest reads up to 5,000 buys per wallet, the newest first. Very active wallets deep in history may lack a baseline (0 character points), which errs toward fewer signals.

## Backtest

`pnpm --filter @tell/signals backtest -- --venues world,polymarket` (on the server):
- replays every buy with **as-of** features
- records each signal the engine would have fired (`signal_backtest`)
- grades it against the real outcome
- compares it with a baseline of all resolved buys above the venue minimum

**How to read it:** `edge` = win rate − average price paid. A signal adds information only if its edge beats the baseline's. A signal on 9¢ outcomes that win 20% of the time has a +11¢ edge, even though most of its picks lose.

**Kept out of the backtest on purpose** (they would leak the future): current skill scores and funding-trail skill. They're used live only.

**Wallet age near the data start is "unknown"** (first seen within 7 days of the venue's first trade), because we can't tell new wallets from ones we started watching late.

### Run 2026-12-06 (local, World only, mostly 5- and 15-minute crypto markets)

| | Signals | Win rate | Avg price | Edge |
|---|---|---|---|---|
| Baseline: all World buys ≥ $20 | 17,981 | 0.49 | 0.514 | −0.024 |
| `fresh_wallet_large_bet` | 487 | 0.565 | 0.616 | −0.051 |
| `unusual_flow` 35–44 | 1,333 | 0.358 | 0.387 | −0.029 |
| `unusual_flow` 45–49 | 53 | 0.265 | 0.329 | −0.063 |
| `unusual_flow` 50–59 | 18 | 0.000 | 0.206 | −0.206 |

**Conclusion:** on short crypto markets the insider-style score adds **no** information, and fresh wallets do slightly worse than average. That's expected: nobody knows the next 5 minutes of BTC in advance, so the edge there is speed, not information.

**Decision:** these markets are excluded from insider-style signals and reserved for the fast-reaction model (PLAN.md §14.1b). The meaningful test is event markets (Polymarket history plus World sports), to be run once those downloads finish.

## Signal Ledger (`ledger.ts`, `merkle.ts`)

- **Commit:** every 60 seconds, new signals' `payload_hash`es go into a sorted-pair sha256 Merkle tree. Its root is written to **Solana devnet** in a Memo transaction from `6aNzYAD2oMJaDTfHMx8B4LNmPrteam2o6tL41cE1CsC9` (a fee-only keypair; `LEDGER_*` in `.env`).
  - Memo format: `tell:v1:batch:<id>:root:<hex>:n:<count>`
  - Stored in `ledger_batches`, with per-signal proofs in `ledger_proofs`
- **Verify:** `tsx src/main.ts verify <signal id>` recomputes the root from the payload hash and proof, then checks the memo in the committed transaction.
- **Self-test:** `scripts/ledger-selftest.ts`, against a non-production database. It committed and verified on devnet on 2026-12-06 (tx `4vmEQ2dL…ae4Tz`, landed 1 second after firing).
- **Mainnet:** switching is a config change (`LEDGER_CLUSTER`, `LEDGER_RPC_URL`, a funded mainnet keypair). Cost is about one transaction per minute.

## Not built yet

- `smart_money_move` (needs lean history over time)
- the news component and the `pre_news_timing` signal (news matcher)
- Polymarket funding trails and entities (Polygon)
- ML probability beside the rules score (PLAN.md §14)
