# Intelligence layer: how it works

Code: `services/intel` (positions, skill, lean, entities), `services/ingest-world/src/funding.ts` (funding trails). Plan references: PLAN.md §12–14.

Everything here is **per venue**. World now; Polymarket next, on the same tables with a `venue` dimension. There's no cross-venue wallet linking (decided 2026-12-06).

## Positions and P&L (`wallet_positions`, ClickHouse)

- **One row per wallet × market × outcome,** rebuilt from every fill (`world_fills FINAL`). Rebuilt in full every 5 minutes, which is cheap at this scale and immune to duplicate inserts upstream.
- **Wallet** = the decoded `taker`, i.e. the position holder.
- **Market outcome** comes from Postgres through the ClickHouse dictionary `markets_dict`.
- **`settle_value`:**
  - a resolved winner pays 1 per token; a loser pays 0
  - an open position is marked at the last traded price
- **`pnl`** = `settle_value + sell_received − buy_paid`. Fees are included on both sides, because `buy_paid` and `sell_received` are what the wallet actually paid and got.
- **Segment:** `fast` is up/down crypto markets; `event` is everything else.

## Skill (`wallet_scores`, Postgres)

- **Edge** = stake-weighted `(outcome − entry price)` over resolved positions. Positive means the wallet buys outcomes for less than they turn out to be worth.
- **Skill** = `n / (n + k) × edge`: Bayesian shrinkage toward zero.
  - `k = 30` for event markets, `100` for fast markets
  - one lucky long shot can't top the board
- **Percentile** within each category, only for wallets with ≥ 5 resolved markets.
- **Categories:** `fast`, `event`, `cat:<category>`, `all`.
- **Excluded:** positions where a wallet sold more than we saw it buy (it bought before our history starts).

## Smart-money lean (`market_lean`, Postgres)

For each open market:
- **Lean** = the skill-weighted share of top-decile wallets' exposure that sits on YES, using each wallet's skill in the market's segment.
- **`disagreement`** = `lean_yes − crowd_yes`. This feeds the "smart vs crowd" signal and the Tug of War visual.

## Funding trails (`wallet_funding`, `wallet_profile`, Postgres)

- **What counts as funding:** SOL, CASH, USDC or USDT **sent to a wallet by someone else**. Self-initiated swaps, World trades and redemptions are excluded.
- **Which transactions are read:** each wallet's first 3 transactions, plus up to 8 in the week before its first World trade.
- **Wallet age is Solana age, not World age.** Many World traders are wallets active since 2024. A wallet with more than 3,000 transactions is "established": too old and busy to page to its start.
- **Who gets checked:** queued wallets only (`funding_queue`).
  - batch: wallets with a trade ≥ $100, and top-skill wallets
  - live: the signal engine (next) queues wallets behind flagged trades
- **Cost:** about 13 credits per wallet.
- **Funder classification:** each funder is classified once (`known_addresses`). A funder with more than about 2,000 transactions a day is a **hub** (exchange or service) and never links wallets.

## Funder classification: services vs people (`known_addresses`)

A funder is a **service** (never links wallets) if any of these apply:
1. **Seeded World account:** makers, fee wallet, DFlow lander, pools, the operator.
2. **Helius Wallet Identity label** (beta, paid plans, batch of 100): exchanges, bridges, market makers, DeFi, casinos, payment apps, scams.
   - **Proof it matters:** on the first 40 funders it labelled 12. **5 of those (Binance, Binance US, Kraken, deBridge, a LI.FI integrator) were ones the behaviour check had wrongly called person-like.**
3. **Behaviour:** more than about 2,000 transactions a day (`hub`).
4. **Many depositors:** funders that seeded 10+ wallets get 25 recent transactions sampled; 10+ distinct depositors means a service.

Otherwise the funder is person-like (`wallet`, or `fanout` if it seeded many wallets).

## Entities (`entities`, `entity_members`, `wallets.entity_id`, Postgres)

There's no connection-count cap. Services are excluded by evidence, not by how many wallets they touch. Rationale: a person running a burner farm is exactly the pattern Tell should catch.

| Kind | Meaning | Built from |
|---|---|---|
| **cluster** | Same owner, high confidence | Union-find over strong links (≥ 0.8): `co_signer` / `proceeds_destination` (0.99), `funded_by` from a personal wallet that seeded only **1–2** wallets (0.85), and `co_trade` (0.85) |
| **family** | One person-like funder plus every wallet it seeded (**3+**) | `wallet_funding`. Funding alone means "same family", not "same owner" |
| **review** | A same-owner cluster above 200 wallets | Kept and flagged for a human look, never dropped |

- **`co_trade`:** two members of the same family buying the **same market and side within 10 minutes, in 2+ markets**, as taker or payer. That turns family members into same-owner cluster members.
- **Family stats** (`entities.stats`): `seeded`, `span_days`, `first_seed`, `co_trading_pairs`. These feed the unusual-flow score, e.g. "funded by a wallet that seeded 180 wallets in 10 days".
- **Ids:** `E-…` for clusters (hash of the smallest member), `F-…` for families (hash of the funder). Both are stable across runs.

**Observation (2026-12-06):** most clusters are **pairs**, one payer wallet plus one position wallet, because that's how World's app is built. So "a person" on World is usually two wallets.

## Known limits and next steps

- **Skill is per wallet for now;** per entity comes next, since a person is often two wallets.
- **Sports and event markets will only get skill scores** once history brings in their resolutions.
- **Helius identity's credit cost isn't documented.** It's only called for funders, in batches; check usage on the Helius dashboard.
