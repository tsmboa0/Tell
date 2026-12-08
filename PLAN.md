# Tell: Product and Build Plan

> **Every market has a tell.**  
> Tell is an intelligence platform for prediction markets and perps on Solana. It reads every trade, works out who is behind it and how good they are, flags flow that looks informed, checks every settlement, and grades its own signals in public.

This document is the complete plan for building Tell. Someone who has never seen the earlier conversations should be able to pick it up and build the platform end to end. It covers product, design, architecture, data, schemas, engines, ML, visuals, APIs, build phases, operations and risks.

- **Status:** plan v1, written Dec 5, 2026.
- **Working name:** "Tell".
- **First target:** Solana Foundation Perps and Prediction Markets Hackathon, Infrastructure vertical (price feeds, data and analytics, risk dashboards, settlement). Submissions close **Tue Dec 8, 2026, 4pm ET**. Judges include World, Phoenix and Solflare.
- **Backup target:** Superteam × CoinGecko Long Tail hackathon, "Analytics, data and media" track, closes Dec 15, 2026.
- **After the hackathons:** Tell ships to production and gets real users either way.

---

## Table of contents

1. [What Tell is](#1-what-tell-is)
2. [The problem](#2-the-problem)
3. [How Tell stands out](#3-how-tell-stands-out)
4. [Scope and principles](#4-scope-and-principles)
5. [Users and their jobs](#5-users-and-their-jobs)
6. [How the platform works, end to end](#6-how-the-platform-works-end-to-end)
7. [System architecture](#7-system-architecture)
8. [Tech stack](#8-tech-stack)
9. [Data sources](#9-data-sources)
10. [Ingestion and decoding](#10-ingestion-and-decoding)
11. [Data model and schemas](#11-data-model-and-schemas)
12. [Engines: enrichment, scoring and signals](#12-engines-enrichment-scoring-and-signals)
13. [Signal catalog](#13-signal-catalog)
14. [Machine learning](#14-machine-learning)
15. [Settlement Watch](#15-settlement-watch)
16. [Signal Ledger (public grading on Solana)](#16-signal-ledger-public-grading-on-solana)
17. [Perps intelligence](#17-perps-intelligence)
18. [Watchers (AI analysts) and alerts](#18-watchers-ai-analysts-and-alerts)
19. [API, WebSocket, webhooks and MCP](#19-api-websocket-webhooks-and-mcp)
20. [Design system](#20-design-system)
21. [The interaction model: Read it, See it, Prove it](#21-the-interaction-model-read-it-see-it-prove-it)
22. [Interactive visual elements](#22-interactive-visual-elements)
23. [Pages and screens](#23-pages-and-screens)
24. [Accounts, plans and onboarding](#24-accounts-plans-and-onboarding)
25. [Repository structure](#25-repository-structure)
26. [Build phases](#26-build-phases)
27. [Testing and quality](#27-testing-and-quality)
28. [Operations, security and cost](#28-operations-security-and-cost)
29. [Trust, legal and ethics](#29-trust-legal-and-ethics)
30. [Metrics](#30-metrics)
31. [Risks and mitigations](#31-risks-and-mitigations)
32. [Open questions](#32-open-questions)
33. [Glossary](#33-glossary)

---

## 1. What Tell is

In poker, a *tell* is a small behaviour that gives away what a player holds. Markets have tells too:

- a brand-new wallet buying a 9¢ long shot hours before the news breaks
- a group of linked wallets quietly accumulating one outcome
- skilled traders turning against the crowd
- a cluster of leveraged longs sitting just above a liquidation wall

Tell finds those tells and explains them.

Tell is an **intelligence platform**, not a trading venue. It does five things:

1. **Reads everything on-chain.** Every World prediction-market trade, position and resolution, plus perps positions on Solana's main perps venues.
2. **Knows who is behind the flow.** It links wallets into entities through funding paths and behaviour, and scores each wallet's skill after adjusting for luck.
3. **Flags flow that looks informed,** with a score that explains itself, and pairs every signal with a plain-English sentence and an interactive visual.
4. **Checks every settlement** against public evidence and flags anything late or mismatched.
5. **Grades itself in public.** Every signal is hashed to Solana the moment it fires and graded after the market resolves. Anyone can audit the track record.

Tell never trades for anyone, never holds funds and never asks a user to sign a transaction. Where a user wants to act, a link sends them to the venue.

---

## 2. The problem

### Prediction markets on Solana are growing, but traders are flying blind

- **There are no good analytics for Solana prediction markets.** Polymarket has a mature ecosystem of dashboards and insider-flow bots, but World (world.xyz) and other Solana venues have almost nothing. Positions live in user wallets as Token-2022 mints, so the data is all public, but nobody turns it into intelligence.
- **Prices hide who is moving them.** A 9¢ → 30¢ move might be the crowd chasing a rumour or one well-informed wallet. Venues don't show the difference.
- **Informed trading is real and visible, but unsurfaced.** Late large entries from fresh wallets before news is a known pattern. On Polymarket it's watched heavily; on Solana venues nobody watches.
- **Leaderboards reward luck.** Profit leaderboards are topped by wallets that hit one long shot. Traders who want to learn from skill have no way to separate skill from luck.
- **Settlement is a trust gap.** On World, an operator key calls `determine_outcome` with no on-chain proof and no dispute window, according to a public teardown of its programs. Nobody independently checks resolutions.
- **Perps traders lack positioning intelligence on Solana.** Liquidation maps, skilled-vs-crowd positioning and whale tracking exist for centralised exchanges but are thin for Drift, Jupiter Perps and Phoenix.

### Why existing tools don't solve it

| Tool type | Gap |
|---|---|
| Polymarket dashboards and insider bots | Polygon only. Mostly alert spam with no skill model, no entity graph and no public grading. |
| General chain explorers | Raw transactions, no meaning. No fill reconstruction for RFQ venues like World. |
| Wallet intelligence platforms (Arkham, Nansen) | Broad and expensive. Not built for prediction-market semantics: outcomes, implied probability, resolution, skill. |
| Perps dashboards | CEX-focused; little skill-tiered positioning for Solana venues. |

---

## 3. How Tell stands out

1. **Every signal is graded in public, on Solana.** Signals are committed as hashes (Merkle-batched memo transactions) before anyone sees them, then graded after resolution. The track record can't be edited after the fact. This is also the clearest answer to "why Solana".
2. **Every insight is told twice: a sentence and a scene.** Plain-English text and an interactive visual, linked both ways. Hover the sentence and the visual lights up; click the visual and the sentence highlights.
3. **Skill, not luck.** Wallet skill uses Bayesian shrinkage, so a single lucky long shot doesn't top the board. Leaderboards rank by skill, with profit as a secondary view.
4. **Entities, not addresses.** A funding-graph engine links wallets into entities, so a "fresh wallet" funded two minutes earlier by a known winner is recognised as that winner.
5. **ML live from day one, improving in public.** Models are pre-trained on years of Polymarket history, deployed on World from launch, and graded by the same ledger. Model versions and live accuracy are shown on every page.
6. **It connects prediction markets and perps.** A wallet buying "SOL above $250 by Friday" on World while opening a leveraged SOL long is conviction across markets. Perps prices also give a fair value for World's crypto markets.
7. **Settlement Watch.** An independent check of every resolution against public evidence.
8. **Signature visuals:**
   - The Current, a live money-flow map
   - the Time Ribbon, which rewinds the whole dashboard
   - the Entity Constellation, a wallet cluster explorer
   - Wallet DNA glyphs
   - the Receipts Wall track record
   - Tell Replay

    These are memorable, useful and not copied from anyone.

---

## 4. Scope and principles

### In scope

> **Updated 2026-12-06:** Polymarket is now a first-class monitored venue alongside World. Tell spots signals and intelligence on both, from live trades, wallets, skill, entities and graded signals. **Cross-venue wallet linking is out of scope:** each venue's wallets are analysed on their own. Kalshi may follow as a flow-only venue, because it has no wallet data. Build order: World signal engine first, then Polymarket live ingestion on the same engine. The bullets below describe the original World-only scope and remain true for World.

- **Prediction markets: World only in the product (original scope; see the update above).** Every market page, signal, alert and settlement check covers World.
- **Other prediction venues as data only (original scope; Polymarket is now also monitored live):** Polymarket and Kalshi are ingested behind the scenes for:
  - **ML training data.** Polymarket's long, wallet-level history is the training set.
  - **Cross-reference prices.** "Polymarket says 34¢" on a World market page, where a matching market exists.
  - **The news clock.** A sudden price jump on a big venue is a reliable timestamp for "when the world found out".
- **Perps:** Drift, Jupiter Perps and Phoenix on Solana. Verify Phoenix's perps product and program before building against it.

### Out of scope, permanently

- Placing trades, holding funds, custody, signing transactions.
- "Hedge this position" tools, copy trading that executes, and trading agents with keys.
- Naming or accusing real people. Tell describes wallet behaviour, not identities (see [§29](#29-trust-legal-and-ethics)).

### Principles

1. **Intelligence only.** Action buttons link out to the venue.
2. **Every number explains itself.** Any score opens its inputs, the points each input added, and the transactions behind it.
3. **Graded in public.** Signals are committed before display and graded after resolution.
4. **The content is new; the chart forms are familiar,** or built on a metaphor people already know (river, tug of war, clock, price chart, contribution grid).
5. **Text and visual always as a pair.**
6. **Motion means news.** Only new events animate.
7. **Honest ML.** Model cards, live accuracy, and a "calibrating" label until there's enough graded data.

---

## 5. Users and their jobs

| Persona | Main jobs | Key screens |
|---|---|---|
| **Trader** (active World bettor) | Spot informed flow early; check who is behind a move; follow skilled wallets | Pulse, Radar, Market page, Alerts |
| **Spectator** (follows events, bets small) | See what's happening and why prices move | Pulse, Market page, Brief |
| **Investigator** (journalist, researcher, venue integrity team) | Trace wallet clusters and funding; build a case; export evidence | Entity Explorer, Cases, Wallet profile |
| **Market maker** | Avoid toxic flow; see informed flow before quoting | Radar, Market page, API |
| **Builder** | Use Tell data in bots, apps and agents | API, WebSocket, webhooks, MCP |
| **Perps trader** | See skilled-vs-crowd positioning, liquidation walls, whale moves | Perps overview, Trader profile, Liquidation map |

---

## 6. How the platform works, end to end

This is one signal's life, using the illustrative example from the design work. All times are UTC; every wallet and number is made up.

1. **16:31: funding is traced.** 5,000 USDC leaves an exchange hot wallet for `4xT…pQ`. Two minutes later `4xT…pQ` sends 4,990 CASH to a brand-new wallet `9fQ…k2`. The funding tracer already knows `4xT…pQ` belongs to entity E-0412: three wallets with five earlier long-shot wins in award markets.
2. **18:42:07: the trade.** `9fQ…k2` buys 53,300 YES at 9¢ ($4,797) on a World award market, through the RFQ route. Tell's ingester sees it about 0.6s after the block via Geyser.
3. **18:42:08: decode and enrich.** The decoder rebuilds the fill from token balance changes. Enrichment attaches:
   - wallet age: 2h
   - entity: E-0412, skill top 3% in Awards
   - market context: 3 days to resolution, 9¢
   - no matching news in the news index
4. **18:42:08: score.** The rules score and the ML model (`uf-v0.4`) both run:
   - rules score **91**: surprise-weighted size +24, fresh wallet +18, funding link to a skilled entity +22, knowable outcome +15, no news +12
   - model probability: 0.83
5. **18:42:09: commit.** The signal payload is canonicalised and hashed, then added to the current 60-second Merkle batch. At 18:43:00 the batch root is written to Solana in a memo transaction.
6. **18:42:09: emit.** The signal appears:
   - on Pulse, where The Current's stream turns teal and the Live Brief gains a sentence
   - on Radar
   - in alerts for users watching the market, the entity, or "score ≥ 85"
   - through the WebSocket and webhooks

    Free users see it 15 minutes later.
7. **19:15: cluster accumulation.** Two more E-0412 wallets buy 41,700 YES at 12¢, and a "cluster accumulation" signal (score 88) fires.
8. **23:10: the news breaks.** The news matcher sees a press report; Polymarket's matching market jumps at 23:10 too, confirming the news clock. Lead time is 4h 28m.
9. **Dec 5, 01:12: resolution.** The World operator resolves YES. Settlement Watch checks the official result: **Verified**.
10. **Grading.** The ledger grades both signals as correct and publishes the grade with a Merkle proof linking back to the 18:43 commit. The model's live precision updates and the grade becomes a training label for the next model version.

---

## 7. System architecture

```
                  ┌──────────────────────────────────── SOURCES ─────────────────────────────────────┐
                  │ Yellowstone gRPC (Geyser)   Substreams (world-predict)   RPC (archive, lookups)  │
                  │ World catalog   Pyth   Polymarket (Gamma/CLOB/on-chain)   Kalshi public API      │
                  │ GDELT/news API   Odds API   Exchange-wallet label lists   Perps venue SDKs/APIs  │
                  └──────────────┬───────────────────────────────┬──────────────────────────────────┘
                                 │                               │
                       ┌─────────▼──────────┐          ┌─────────▼──────────┐
                       │ ingest-stream      │          │ ingest-batch       │
                       │ (Rust) live tx     │          │ backfill, catalog, │
                       │ + account updates  │          │ prices, news,      │
                       └─────────┬──────────┘          │ external venues    │
                                 │                     └─────────┬──────────┘
                                 ▼                               ▼
                        ┌──────────────────────────────────────────────────┐
                        │ BUS: Redis Streams (Phase 0) → Redpanda (v1+)    │
                        │ topics: tx.raw, world.fill, world.event,         │
                        │ transfer, perps.event, price, news, signal       │
                        └───────┬───────────────┬───────────────┬──────────┘
                                ▼               ▼               ▼
                    ┌───────────────┐ ┌──────────────────┐ ┌───────────────────┐
                    │ decoder       │ │ enricher         │ │ entity engine     │
                    │ fills from    │ │ wallet, market,  │ │ funding graph,    │
                    │ balance deltas│ │ news, price ctx  │ │ link model, labels│
                    └──────┬────────┘ └────────┬─────────┘ └─────────┬─────────┘
                           └──────────┬────────┴───────────┬─────────┘
                                      ▼                    ▼
                          ┌─────────────────────┐ ┌──────────────────────┐
                          │ scoring engine      │ │ ml-service (Python)  │
                          │ rules + calls ML    │◀┤ models: uf, anom,    │
                          │ emits signals       │ │ link, style, tell-est│
                          └─────────┬───────────┘ └──────────────────────┘
                                    ▼
          ┌────────────┬────────────┼─────────────┬──────────────┬────────────────┐
          ▼            ▼            ▼             ▼              ▼                ▼
   ┌───────────┐ ┌──────────┐ ┌────────────┐ ┌──────────┐ ┌────────────┐ ┌──────────────┐
   │ ledger    │ │ alerts   │ │ settlement │ │ watchers │ │ grader     │ │ realtime hub │
   │ Merkle +  │ │ rules,   │ │ watch      │ │ LLM      │ │ resolves,  │ │ WebSocket    │
   │ memo tx   │ │ delivery │ │            │ │ analysts │ │ labels     │ │ fan-out      │
   └───────────┘ └──────────┘ └────────────┘ └──────────┘ └────────────┘ └──────┬───────┘
                                                                                │
   STORAGE: ClickHouse (events, timeseries, features) · Postgres (app, entities, signals, users)
            · Redis (cache, pubsub, rate limits) · S3/R2 (models, snapshots, exports)
                                                                                │
                         ┌──────────────────────────────┐   ┌───────────────────▼──────┐
                         │ api (TypeScript, Hono)       │◀──┤ web (Next.js)            │
                         │ REST, WS, webhooks, MCP      │   │ Pulse, Radar, Explorer…  │
                         └──────────────────────────────┘   └──────────────────────────┘
```

### Design decisions

- **Event-driven.** Every stage reads from and writes to the bus, so stages scale and restart independently, and the same code replays history for backtests.
- **Idempotent writes.** Every event has a deterministic id (`signature:instruction_index:leg`). ClickHouse uses `ReplacingMergeTree`, so replays don't double count.
- **Commitment levels.** Process at `confirmed` for speed. Re-check at `finalized` and mark any rolled-back events as reverted. Rollbacks are rare, but signals on them must be withdrawn.
- **Replay = backtest.** The scoring engine runs on historical bus replays with the same code, which is how scores are calibrated and models evaluated.

---

## 8. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Live ingestion | **Rust** with `yellowstone-grpc-client`, `solana-transaction-status` | Throughput, mature Geyser client. A TypeScript ingester is acceptable for the hackathon if the team is faster in TS. |
| Backfill | **Substreams** (`world-predict` package) + RPC for fills | Substreams covers market events; fills need balance-delta decoding |
| Bus | **Redis Streams** (Phase 0) → **Redpanda** (v1+) | Simple first, Kafka-compatible later |
| Analytics store | **ClickHouse** (self-hosted or ClickHouse Cloud) | Fast time-series and aggregation; materialized views as the feature store |
| App store | **Postgres** (Neon/Supabase/RDS) | Entities, signals metadata, users, alerts, cases |
| Cache, pubsub, rate limits | **Redis** | |
| Object storage | **Cloudflare R2** or S3 | Model artifacts, exports, snapshots |
| Services and API | **TypeScript, Node 22, Hono**, Zod, Drizzle ORM | One language with the web app; Zod schemas shared |
| ML | **Python 3.12**: LightGBM, scikit-learn, HDBSCAN, pandas/polars, FastAPI for serving, ONNX for portability | Standard and fast |
| LLM | **Claude API**: `claude-sonnet-5-5` for briefs and Watchers, `claude-haiku-5-5` for high-volume classification (news matching, labels) | Quality plus cost control |
| Embeddings | A hosted embedding model or open-source `bge`-class model | News ↔ market matching, cross-venue matching |
| Web | **Vite + React 19 SPA, TypeScript, Tailwind v4, d3, TanStack Query**, served as static files by the API process | Changed 2026-12-06 from Next.js: one small process on the shared server instead of a Next.js server (saves 200–400 MB). SSR for public pages can be added later if SEO needs it. See docs/web.md |
| Price charts | **TradingView Lightweight Charts** | Fast, familiar to traders |
| Graphs | **Sigma.js + Graphology** (WebGL) | Tens of thousands of nodes |
| Custom visuals | **visx + D3** (SVG), **PixiJS** or Canvas 2D for particles (The Current) | |
| Heavy heatmaps | **deck.gl** (only if needed) | |
| Auth | Sign-in with Solana (SIWS) + optional email (magic link) | No custody, read-only |
| Payments | USDC on Solana (Solana Pay) + Stripe for cards | |
| Hosting | Vercel (web), Fly.io or Hetzner (ingesters, workers, ClickHouse), managed Postgres | |
| Observability | OpenTelemetry → Grafana (Tempo/Loki/Prometheus), Sentry | |
| Monorepo | **pnpm + Turborepo**; Cargo workspace for Rust; uv for Python | |

---

## 9. Data sources

| Source                                                  | What it gives                                                                                                                                                                      | On-chain?          | Access                                                                                         | Phase                                        |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Yellowstone gRPC (Geyser)**                           | Live transactions and account updates for World's program, outcome mints, CASH/USDC transfers, perps programs                                                                      | ✅                  | Paid provider: Helius, Triton, QuickNode or Chainstack                                         | 0                                            |
| **RPC**                                                 | Transaction lookups, account reads, archive history                                                                                                                                | ✅                  | Same provider                                                                                  | 0                                            |
| **Substreams** `world-predict@v0.1.0`                   | World events: `split`, `merge`, `initialize_market`, `determine_outcome`, `redeem_outcome_for_users`, `close_market` (start block ~431000000). **Does not cover fills or prices.** | ✅                  | substreams.dev (StreamingFast or Pinax endpoint)                                               | 0                                            |
| **World market catalog**                                | Question text, rules, categories, end times, mint addresses. Endpoint: `markets-api-proxy.world-xyz.workers.dev/api/v1/markets`, **undocumented and may change**                   | ❌                  | Public; ask World for an official feed                                                         | 0                                            |
| **chainstacklabs/world-xyz-research**                   | Program IDs, reverse-engineered decode notes                                                                                                                                       | n/a                | GitHub. **Do not run its** `selfserve/` **scripts: they broadcast real mainnet transactions.** | 0                                            |
| **Pyth (Hermes)**                                       | Crypto prices for fair value and crypto-market settlement checks                                                                                                                   | ✅/API              | Free                                                                                           | 0                                            |
| **GDELT** (+ optional paid news API)                    | News timestamps for "no news yet" and lead time                                                                                                                                    | ❌                  | Free / paid                                                                                    | 0                                            |
| **Polymarket**                                          | Market metadata (Gamma API), prices and trades (CLOB API, on-chain on Polygon via public datasets or subgraphs), resolutions                                                       | partly ✅ (Polygon) | Free                                                                                           | 0 (history for training), 1 (live cross-ref) |
| **Kalshi public API**                                   | Market prices and trade prints (no wallets)                                                                                                                                        | ❌                  | Free tier                                                                                      | 1                                            |
| **Odds API** (e.g. The Odds API)                        | Bookmaker consensus for sports fair value                                                                                                                                          | ❌                  | Paid tier                                                                                      | 1                                            |
| **Exchange and bridge wallet labels**                   | Who owns hot wallets, bridges, market makers                                                                                                                                       | ❌                  | Build our own list from public sources; optional paid labels later                             | 0 (seed list)                                |
| **Drift / Jupiter Perps / Phoenix**                     | Positions, fills, funding, liquidations, oracle prices                                                                                                                             | ✅ mostly           | On-chain accounts + official SDKs/data APIs                                                    | 1                                            |
| **DFlow**                                               | Route and maker identification for World fills (JanusFI, BisonFI)                                                                                                                  | ✅                  | On-chain; optional read-only quote API for indicative prices (check terms)                     | 0                                            |
| **Jupiter Prediction API** (`api.jup.ag/prediction/v1`) | Possible extra Solana prediction data                                                                                                                                              | ❌                  | Public                                                                                         | Later, optional                              |

**API keys needed for the hackathon:** one Geyser/RPC provider plan. Everything else (Substreams, World catalog, Pyth, GDELT, Polymarket public APIs) needs no key or only a free key. **No World API key is needed** to read World, because everything except question text lives on-chain.

### World facts the decoder depends on

Verify all of these against the chain before relying on them; World's programs are upgradeable.

- Program: `prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM` (prediCt). No public IDL.
- **Trading model:** request-for-quote via the DFlow router to makers (JanusFI, World-affiliated; BisonFI). **There is no "fill" instruction:** a trade is a transaction in which outcome tokens and CASH change hands, so price must be derived from token balance deltas.
- **Outcome tokens:** YES/NO are Token-2022 mints held in user wallets. The mints have a permanent delegate.
- **Fees:** set per fill (`platform_fee_ubps`, observed from about 0% to about 8%).
- **Collateral:** CASH, Bridge's stablecoin, which has a freeze authority.
- **Resolution:** the operator key calls `determine_outcome` with a u16 (`0` or `10000`). No on-chain proof, no dispute window.

---

## 10. Ingestion and decoding

### 10.1 Live stream (ingest-stream, Rust)

Subscriptions on Yellowstone gRPC:

1. **Transactions** mentioning: the World program; the DFlow router; known maker accounts; all YES/NO outcome mints (the set is refreshed from the catalog and from `initialize_market` events); the CASH mint for transfers.
2. **Account updates** for: market accounts (state changes); perps position/user accounts (Phase 1).
3. **Slots and blocks** for timing and lag measurement.

For each transaction, emit `tx.raw` containing:

- signature, slot, block time
- account keys (including those loaded from lookup tables)
- instructions and inner instructions
- `preTokenBalances` / `postTokenBalances`
- `preBalances` / `postBalances`
- log messages
- error status

Failed transactions are dropped, apart from optional analytics on failed-attempt rates.

**Lag metric:** `now - block_time` at decode, plus slot distance to the tip, published as `ingest_lag_seconds`. It's shown in the status bar ("0.6s behind chain").

### 10.2 Fill reconstruction (decoder)

Input: `tx.raw`. Output: zero or more `world.fill` records.

```
For each transaction T:
  outcome_deltas = { (owner, mint): post - pre } for token balances where mint ∈ outcome_mints
  cash_deltas    = { owner: post - pre } for CASH (and USDC, if routed)
  if no outcome_deltas: skip (it may still be a transfer: handled by the transfer decoder)

  Classify the transaction by the World instructions present (from Substreams decoding or our own
  instruction discriminators):
    - split    (collateral → YES+NO complete set)   → world.event(split)
    - merge    (YES+NO → collateral)                → world.event(merge)
    - redeem   (winning outcome → collateral)       → world.event(redeem)
    - otherwise, if outcome tokens move between two parties and CASH moves the opposite way → trade

  For a trade:
    taker = the owner whose outcome balance changed and who signed the transaction
            (fee payer / user signer, not a maker or program-owned account)
    maker = the counterparty owner (JanusFI/BisonFI or another maker account, by known address list)
    side  = BUY if taker outcome delta > 0, else SELL
    qty   = |taker outcome delta| (normalised by mint decimals)
    gross = |taker CASH delta|
    fee   = CASH delta to the platform fee account (if present) or computed from platform_fee_ubps
    price = (gross - fee) / qty    for BUY   (the price the maker received per token)
            (gross + fee) / qty    for SELL
    effective_price = gross / qty  (what the taker actually paid or received)
    outcome = YES or NO by mint; if NO, implied_yes_price = 1 - price
    emit world.fill{ id = signature:leg, … }
```

Edge cases to handle and test:

- **Multi-leg transactions:** several fills in one transaction, so leg indexes are needed.
- **Atomic split + sell:** a taker buys NO by splitting and selling YES. Net the legs and emit one economic fill plus an event record.
- **Routed collateral:** USDC → CASH conversion inside the same transaction. Use the CASH leg for price and record the conversion separately.
- **Token-2022 extensions:** transfer fees or hooks on mints, if World enables them. The permanent delegate can move tokens without the owner signing; record these as `delegate_transfer` events and **never** treat them as trades.
- **Rounding:** use integer base units end to end and convert at the edge.
- **Reverts:** a rolled-back slot sets `reverted = 1` on affected rows.

The validation target is 100% agreement with a hand-labelled golden set of 200 transactions covering every case above ([§27](#27-testing-and-quality)).

### 10.3 Transfers (funding graph input)

Decode SOL, USDC and CASH transfers (system and token programs, inner instructions included) involving any wallet that has ever touched World or the perps venues, plus one hop out. Emit `transfer` events. Ingesting every Solana transfer is unnecessary and expensive, so maintain a **watch set** that grows:

- whenever a new wallet trades, its last 30 days of inbound funding are backfilled through RPC
- its funders are added to the watch set with a time-to-live

### 10.4 Batch ingestion (ingest-batch, TypeScript workers)

| Job | Schedule | Output |
|---|---|---|
| Catalog sync | every 2 min | `markets`, `outcome_mints` (Postgres); new mints added to stream filters |
| Substreams backfill | once, then catch-up | `world_market_events` |
| Fill backfill | once over history (RPC `getSignaturesForAddress` per outcome mint + `getTransaction`), parallelised and rate-limited | `world_fills` |
| Pyth prices | live (Hermes streaming) | `oracle_prices` |
| News | every 1 min (GDELT), dedupe | `news_events` |
| Polymarket history | once (all resolved markets and trades), then daily | `ext_markets`, `ext_trades`, `ext_resolutions` |
| Polymarket/Kalshi live prices for matched markets | every 30s | `ext_prices` |
| Label lists | daily | `wallet_labels` |
| Perps (Phase 1) | live via stream + periodic snapshots | `perps_*` tables |

---

## 11. Data model and schemas

### 11.1 ClickHouse (events, time series, features)

```sql
-- World fills (economic trades)
CREATE TABLE world_fills (
  id               String,          -- signature:leg
  signature        String,
  slot             UInt64,
  block_time       DateTime64(3, 'UTC'),
  market_id        String,          -- World market account
  outcome          Enum8('YES' = 1, 'NO' = 2),
  side             Enum8('BUY' = 1, 'SELL' = 2),
  taker            String,
  maker            String,
  maker_label      LowCardinality(String),   -- JanusFI, BisonFI, other
  qty              Decimal(38, 6),
  price            Decimal(18, 8),           -- 0..1 per outcome token, ex-fee
  effective_price  Decimal(18, 8),
  implied_yes      Decimal(18, 8),
  notional_usd     Decimal(38, 6),
  fee_usd          Decimal(38, 6),
  fee_ubps         UInt32,
  route            LowCardinality(String),   -- dflow, direct, other
  reverted         UInt8 DEFAULT 0,
  ingested_at      DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(block_time)
ORDER BY (market_id, block_time, id);

-- World lifecycle events
CREATE TABLE world_market_events (
  id          String,
  signature   String,
  slot        UInt64,
  block_time  DateTime64(3, 'UTC'),
  market_id   String,
  kind        Enum8('initialize'=1,'split'=2,'merge'=3,'determine_outcome'=4,'redeem'=5,'close'=6,'delegate_transfer'=7),
  wallet      String,
  amount      Decimal(38, 6),
  outcome_bps Nullable(UInt16),     -- determine_outcome: 0 or 10000
  signer      String,
  reverted    UInt8 DEFAULT 0
) ENGINE = ReplacingMergeTree
ORDER BY (market_id, block_time, id);

-- Transfers (funding graph)
CREATE TABLE transfers (
  id          String,
  signature   String,
  block_time  DateTime64(3, 'UTC'),
  mint        LowCardinality(String),  -- SOL, USDC, CASH, other
  from_owner  String,
  to_owner    String,
  amount      Decimal(38, 9),
  amount_usd  Decimal(38, 6)
) ENGINE = ReplacingMergeTree
ORDER BY (to_owner, block_time, id);

-- Position snapshots (derived; materialized from fills + events)
CREATE TABLE world_positions (
  wallet      String,
  market_id   String,
  outcome     Enum8('YES' = 1, 'NO' = 2),
  as_of       DateTime64(3, 'UTC'),
  qty         Decimal(38, 6),
  avg_cost    Decimal(18, 8),
  realized    Decimal(38, 6)
) ENGINE = ReplacingMergeTree(as_of)
ORDER BY (wallet, market_id, outcome);

-- Market candles (1m), built by materialized view from world_fills
CREATE TABLE market_candles_1m (
  market_id   String,
  ts          DateTime('UTC'),
  open        Decimal(18,8), high Decimal(18,8), low Decimal(18,8), close Decimal(18,8),
  vwap        Decimal(18,8),
  volume_usd  Decimal(38,6),
  trades      UInt32,
  buy_yes_usd Decimal(38,6), buy_no_usd Decimal(38,6)
) ENGINE = SummingMergeTree   -- or AggregatingMergeTree with -State columns for open/close
ORDER BY (market_id, ts);

-- Oracle and external prices
CREATE TABLE oracle_prices (feed String, ts DateTime64(3,'UTC'), price Float64, conf Float64)
ENGINE = MergeTree ORDER BY (feed, ts);

CREATE TABLE ext_prices (venue LowCardinality(String), ext_market_id String, ts DateTime64(3,'UTC'),
  yes_price Float64) ENGINE = MergeTree ORDER BY (venue, ext_market_id, ts);

CREATE TABLE ext_trades (venue LowCardinality(String), ext_market_id String, ts DateTime64(3,'UTC'),
  wallet Nullable(String), side String, outcome String, qty Float64, price Float64, notional_usd Float64)
ENGINE = MergeTree ORDER BY (venue, ext_market_id, ts);

-- News
CREATE TABLE news_events (id String, ts DateTime64(3,'UTC'), source String, url String, title String,
  lang LowCardinality(String), embedding Array(Float32))
ENGINE = ReplacingMergeTree ORDER BY (ts, id);

-- Perps (Phase 1)
CREATE TABLE perps_fills (id String, venue LowCardinality(String), block_time DateTime64(3,'UTC'),
  market LowCardinality(String), wallet String, side Enum8('LONG'=1,'SHORT'=2), action LowCardinality(String),
  size_usd Decimal(38,6), price Float64, leverage Float32, fee_usd Decimal(38,6))
ENGINE = ReplacingMergeTree ORDER BY (venue, market, block_time, id);

CREATE TABLE perps_positions (venue LowCardinality(String), wallet String, market LowCardinality(String),
  as_of DateTime64(3,'UTC'), side Enum8('LONG'=1,'SHORT'=2), size_usd Decimal(38,6), entry Float64,
  liq_price Float64, leverage Float32, upnl_usd Decimal(38,6))
ENGINE = ReplacingMergeTree(as_of) ORDER BY (venue, market, wallet);

CREATE TABLE perps_liquidations (id String, venue LowCardinality(String), block_time DateTime64(3,'UTC'),
  market LowCardinality(String), wallet String, side Enum8('LONG'=1,'SHORT'=2), size_usd Decimal(38,6), price Float64)
ENGINE = ReplacingMergeTree ORDER BY (venue, market, block_time, id);

CREATE TABLE perps_funding (venue LowCardinality(String), market LowCardinality(String), ts DateTime('UTC'),
  rate_hourly Float64, oi_long_usd Float64, oi_short_usd Float64, mark Float64, oracle Float64)
ENGINE = MergeTree ORDER BY (venue, market, ts);

-- Feature store: one row per scored trade (written by enricher; used for training and for explaining)
CREATE TABLE trade_features (
  fill_id String, block_time DateTime64(3,'UTC'), market_id String, wallet String, entity_id Nullable(String),
  notional_usd Float64, size_vs_liquidity Float64, price Float64, surprise Float64,
  wallet_age_hours Float64, wallet_prior_trades UInt32, funded_minutes_before Nullable(Float64),
  funder_entity_skill_pct Nullable(Float32), entity_skill_pct Nullable(Float32), category LowCardinality(String),
  hours_to_resolution Float64, knowability Float32, news_hits_24h UInt16, ext_price_gap Nullable(Float64),
  vol_zscore_1h Float64, concurrent_entity_wallets UInt16, maker_label LowCardinality(String),
  -- labels, filled in after resolution
  label_resolved_direction Nullable(UInt8), label_lead_minutes Nullable(Float64), label_informed Nullable(UInt8)
) ENGINE = ReplacingMergeTree ORDER BY (market_id, block_time, fill_id);
```

### 11.2 Postgres (application, entities, signals, users)

```sql
-- Markets and mints
CREATE TABLE markets (
  id text PRIMARY KEY,              -- World market account
  venue text NOT NULL DEFAULT 'world',
  question text NOT NULL,
  rules text,
  category text,                    -- politics, sports, crypto, awards, economics, corporate, other
  knowability real,                 -- 0..1, how knowable the outcome is in advance (see §12.3)
  opens_at timestamptz, ends_at timestamptz, resolves_at timestamptz,
  status text NOT NULL,             -- open, closed, resolved, voided
  resolved_outcome text,            -- YES, NO, VOID
  resolved_tx text,
  yes_mint text UNIQUE, no_mint text UNIQUE,
  settlement_source text,           -- parsed from rules: e.g. 'pyth:SOL/USD close 2026-12-31T23:59Z'
  ext_matches jsonb DEFAULT '[]',   -- [{venue, ext_market_id, confidence, rules_diff}]
  updated_at timestamptz DEFAULT now()
);

-- Wallets and entities
CREATE TABLE wallets (
  address text PRIMARY KEY,
  first_seen timestamptz, last_seen timestamptz,
  entity_id text REFERENCES entities(id),
  kind text DEFAULT 'user',         -- user, maker, exchange, bridge, program, venue
  label text, label_source text,
  style text,                       -- from style clustering
  dna jsonb,                        -- glyph inputs (see §22.8)
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE entities (
  id text PRIMARY KEY,              -- E-0412
  display_name text,                -- generated, e.g. "Award long-shot group"
  kind text DEFAULT 'cluster',      -- cluster, exchange, maker, labelled
  confidence real,                  -- overall link confidence
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE entity_links (         -- evidence edges between wallets
  a text, b text, kind text,        -- funded_by, shared_deposit, co_trade, timing, gas_pattern, model
  weight real, evidence jsonb, model_version text, created_at timestamptz DEFAULT now(),
  PRIMARY KEY (a, b, kind)
);
CREATE TABLE wallet_labels (address text, label text, kind text, source text, confidence real,
  PRIMARY KEY (address, label));

-- Scores (latest; history lives in ClickHouse)
CREATE TABLE wallet_scores (
  address text, category text,      -- 'all' or a category
  n_markets int, n_trades int, volume_usd numeric,
  pnl_usd numeric, roi real,
  edge real, skill real, skill_pct real,        -- see §12.2
  calibration_brier real, avg_lead_minutes real,
  updated_at timestamptz, PRIMARY KEY (address, category)
);
CREATE TABLE entity_scores (entity_id text, category text, skill real, skill_pct real, n_markets int,
  updated_at timestamptz, PRIMARY KEY (entity_id, category));

-- Signals
CREATE TABLE signals (
  id text PRIMARY KEY,              -- S-88213
  type text NOT NULL,               -- see §13
  fired_at timestamptz NOT NULL,
  market_id text, wallet text, entity_id text, venue text DEFAULT 'world',
  score int NOT NULL,               -- 0..100 rules score
  model_prob real, model_version text,
  direction text,                   -- YES, NO, LONG, SHORT
  price_at_fire real,
  reasons jsonb NOT NULL,           -- [{key, label, points, value, evidence:[tx…]}]
  sentence text NOT NULL,           -- plain-English text twin
  payload_hash text NOT NULL,       -- sha256 of canonical payload
  batch_id bigint,                  -- ledger batch
  status text DEFAULT 'live',       -- live, withdrawn (revert), graded
  public_at timestamptz             -- free-tier visibility time (fired_at + 15 min)
);
CREATE TABLE signal_grades (
  signal_id text PRIMARY KEY REFERENCES signals(id),
  graded_at timestamptz, outcome text,          -- correct, incorrect, void, unscorable
  lead_minutes real,                            -- fire → public moment
  price_move real,                              -- fire price → final
  method text, notes text
);
CREATE TABLE ledger_batches (
  id bigserial PRIMARY KEY, window_start timestamptz, window_end timestamptz,
  merkle_root text, n_leaves int, tx_signature text, slot bigint, committed_at timestamptz
);
CREATE TABLE ledger_proofs (signal_id text PRIMARY KEY, batch_id bigint, leaf_index int, proof jsonb);

-- Settlement Watch
CREATE TABLE settlement_checks (
  market_id text PRIMARY KEY, status text,      -- verified, inconclusive, mismatch, late, pending
  expected_outcome text, onchain_outcome text, evidence jsonb, checked_at timestamptz,
  resolution_delay_minutes real
);

-- ML registry
CREATE TABLE models (
  name text, version text, kind text, trained_at timestamptz, train_data jsonb, params jsonb,
  offline_metrics jsonb, artifact_uri text, status text,        -- shadow, live, retired
  PRIMARY KEY (name, version)
);
CREATE TABLE model_live_metrics (name text, version text, as_of date, n_graded int,
  precision_at_80 real, auc real, brier real, PRIMARY KEY (name, version, as_of));

-- Users and product
CREATE TABLE users (id uuid PRIMARY KEY, wallet text UNIQUE, email text UNIQUE, plan text DEFAULT 'free',
  created_at timestamptz DEFAULT now(), last_seen timestamptz);
CREATE TABLE watchlists (id uuid PRIMARY KEY, user_id uuid, kind text, ref text, created_at timestamptz);
CREATE TABLE alert_rules (id uuid PRIMARY KEY, user_id uuid, name text, query jsonb, channels jsonb,
  cooldown_minutes int DEFAULT 15, enabled bool DEFAULT true);
CREATE TABLE alert_deliveries (id bigserial PRIMARY KEY, rule_id uuid, signal_id text, channel text,
  status text, sent_at timestamptz, error text);
CREATE TABLE watchers (id uuid PRIMARY KEY, user_id uuid, name text, instruction text, compiled jsonb,
  schedule text, channels jsonb, enabled bool DEFAULT true);
CREATE TABLE cases (id uuid PRIMARY KEY, user_id uuid, title text, status text, created_at timestamptz);
CREATE TABLE case_items (id uuid PRIMARY KEY, case_id uuid, kind text, ref text, note text,
  pinned_at timestamptz, position jsonb);
CREATE TABLE api_keys (id uuid PRIMARY KEY, user_id uuid, prefix text, hash text, scopes text[],
  rate_limit int, created_at timestamptz, revoked_at timestamptz);
```

### 11.3 Bus event contracts (JSON, versioned)

Every message has `{ "v": 1, "id": "...", "ts": "...", "kind": "...", "data": {...} }`. Zod schemas live in `packages/schemas` and are generated to Rust (via JSON Schema + `typify`) and Python (via `datamodel-code-generator`) so all three languages agree.

---

## 12. Engines: enrichment, scoring and signals

### 12.1 Enricher

For each fill, attach as-of-trade-time context (never future data):

- **Wallet:** age, prior trade count, categories traded, skill and percentile, entity id, labels.
- **Funding:**
  - the minutes since the last inbound funding
  - who funded the wallet and that funder's entity and skill
  - the hop path to the nearest exchange or bridge (up to 3 hops)
- **Market:** category, price, hours to resolution, knowability, 24h volume, liquidity proxy (recent fill sizes at similar prices), external price gap.
- **News:** count of matched news items in the trailing 24h and 2h (from the news matcher).
- **Activity:** volume z-score for this market in the last hour vs its own baseline; concurrent buys by the same entity.

Results go to `trade_features` and to the scoring engine.

### 12.2 Skill and lean

**Edge per wallet** (per category and overall). For each resolved position *p* with stake *s_p*, entry price *π_p* and outcome *o_p* ∈ {0,1}:

```
edge = Σ s_p · (o_p − π_p) / Σ s_p          -- average return per dollar vs implied probability
```

**Skill with Bayesian shrinkage** (k ≈ 30 resolved markets as the prior strength):

```
skill = (n / (n + k)) · edge                -- n = resolved markets
skill_pct = percentile of skill among wallets with n ≥ 5, per category
```

This stops one lucky 4¢ hit from topping the board. The profit leaderboard is still available as a secondary view, with "#212 by skill" shown beside it.

**Smart-money lean** per market: the skill-weighted net YES exposure of wallets in the top skill decile, converted to an implied probability:

```
lean_yes = Σ_w (skill_w⁺ · yes_exposure_w) / Σ_w (skill_w⁺ · |exposure_w|)   mapped to 0..100
```

**Disagreement** = lean_yes − market price, in cents. This drives the Tug of War visual.

**Calibration** per wallet: the Brier score of entry prices vs outcomes, which separates traders who buy cheap for good reasons from those who buy cheap at random.

### 12.3 Knowability

A per-market 0..1 prior for how much the outcome can be known before it's public:

- **High:** award winners decided in advance, corporate announcements, lineups.
- **Low:** live sports scores, crypto price thresholds.

Seeded by category and refined from the **leakage index** in Research: the historic rate of profitable informed-looking entries per category. The LLM classifies new markets into sub-types and a human reviews the classification for the first month.

### 12.4 Unusual-flow score (the rules score, 0–100)

Points are capped per component and summed, then discounts apply.

| Component | Max points | Calculation |
|---|---|---|
| Surprise-weighted size | 25 | `min(25, 25 · log10(1 + notional/liquidity_ref) · (1 − price))`; cheap outcomes and large size score high |
| Fresh wallet | 20 | wallet age < 24h → 20; < 7d → 10; scaled down by prior trade count |
| Funding link | 25 | funded < 6h before trade by an entity with skill_pct ≥ 90 → 25; ≥ 75 → 15; exchange-funded only → 5 |
| Knowability | 15 | `15 · knowability` |
| No news | 15 | no matched news in 24h → 15; in 2h → 8; else 0 |
| Timing | 10 | `hours_to_resolution` < 72 → up to 10 (closer = more) |

| Discount | Effect |
|---|---|
| Known maker or arbitrage wallet | × 0.2 |
| Wallet's style is "market maker" or "hedger" | × 0.5 |
| Price moved toward the outcome before the trade (chasing) | −10 |
| External venue already moved (news is effectively public) | −15 |

The final score is clipped to 0–100. Every component is stored in `reasons` with its value and evidence transactions, so the UI can show exactly why a score is 91.

**ML in the loop (day one):** the informed-flow model's probability is shown beside the rules score. A signal fires when `score ≥ 70 OR model_prob ≥ 0.75`. When the two disagree strongly, the signal is labelled "rules and model disagree" and both are graded separately, which tells us which to trust per category. Once the model beats the rules on graded World data (§14.7), the headline score becomes a blend.

### 12.5 Signal emission

1. Build the canonical payload: sorted keys, fixed decimals, no presentation text except `sentence`.
2. Hash it: `payload_hash = sha256(canonical_json)`.
3. Write it to Postgres with `status = live` and `public_at = fired_at + 15 min`.
4. Enqueue it to the ledger batcher.
5. Publish it on `signal` for realtime fan-out, alerts and Watchers.

Dedupe: the same type, market and entity within a cooldown window (default 30 min) updates the existing signal (`score` up, a `reasons` append) rather than creating a new one.

The **sentence** is generated from a template per signal type, filled with values: *"A {age} wallet put {notional} on {outcome} in "{market}" at {price}. It was funded {minutes} minutes earlier by a group with a top-{pct}% record in {category}."* LLM rewriting is optional and only allowed to rephrase, never to add facts. A unit test checks that every number in the sentence appears in the payload.

---

## 13. Signal catalog

| # | Type | Fires when | Main inputs |
|---|---|---|---|
| 1 | **Unusual flow** | Rules score ≥ 70 or model ≥ 0.75 on a single fill | §12.4 |
| 2 | **Fresh-wallet large bet** | Wallet < 24h old, notional ≥ market p90 | wallet age, size |
| 3 | **Cluster accumulation** | ≥ 2 wallets of one entity buy the same outcome within 6h, combined ≥ p95 | entity graph |
| 4 | **Smart-money move** | Top-decile wallets' net exposure shifts ≥ X in 2h | skill, positions |
| 5 | **Smart vs crowd divergence** | \|lean − price\| ≥ 15¢ with ≥ 5 skilled wallets | lean |
| 6 | **Late entry before close** | Large entry within final 6h before end time on a knowable market | timing, knowability |
| 7 | **Pre-news timing** (retroactive) | After news is matched: positions opened > 1h before the news moment, in its direction | news clock |
| 8 | **Whale entry** | Single fill ≥ $X or ≥ 10% of the market's 24h volume | size |
| 9 | **Coordinated timing** | Several unlinked wallets trade the same outcome within seconds, repeatedly | timing similarity, link model |
| 10 | **Wash / self-trading** | Counterparty and taker in the same entity, or circular flow | entity graph |
| 11 | **Volume anomaly** | Anomaly model flags a market's activity vs its baseline | anomaly model |
| 12 | **Cross-venue gap** | World price differs from a matched external market by ≥ 8¢ with matching rules | ext prices, rules diff |
| 13 | **Settlement mismatch** | On-chain outcome differs from the evidence | Settlement Watch |
| 14 | **Late settlement** | No resolution by `resolves_at` + grace | Settlement Watch |
| 15 | **Perps whale open** | Position ≥ $X or ≥ 2% of OI by a skilled or fresh wallet | perps positions |
| 16 | **Liquidation cascade risk** | ≥ $X of liquidations within a 2% price move | liquidation map |
| 17 | **Funding / crowding extreme** | Funding beyond its 95th percentile + lopsided OI + nearby liquidation wall | perps funding |
| 18 | **Skilled-trader move (perps)** | A top-decile perps trader opens, adds to or closes a position | trader skill |
| 19 | **Prediction market ↔ perps conviction** | The same entity takes the same view in a World crypto market and a perp within 24h | cross-module join |
| 20 | **Fair-value gap** | World crypto market price differs from the perps/Pyth-implied probability by ≥ 10¢ | fair value |

Every signal type has:

- a template sentence
- a visual twin (which visual shows it, §22)
- a grading rule (§16.3)
- a default alert threshold

---

## 14. Machine learning

### 14.1 Philosophy

- **ML is live from day one, honestly labelled.** Models are pre-trained on external data, deployed in shadow mode for a day, then shown beside the rules score.
- **Every model has a public card:** version, training data, offline metrics, live graded metrics.
- **World-specific metrics are labelled "calibrating"** until a model has ≥ 100 graded World signals.
- **Retrain weekly** (automated pipeline). Promote a new version only if it beats the live one on a time-based holdout **and** on recent graded World signals.
- **No leakage:** features are computed strictly as of trade time, splits are by time (never random), and markets are grouped so one market never sits in both train and test.

### 14.1b Training data: decision of 2026-12-06

World is busy (about 33k program transactions a day), so its own trades are training data from day one, combined with Polymarket and Kalshi:

| Model | Training data |
|---|---|
| Informed flow, event markets (politics, sports, awards, corporate) | Polymarket + World event markets pooled, `venue` as a feature, World trades weighted up, evaluation always on a held-out World period |
| **Fast-reaction flow** (new model `fast`), short crypto up/down markets | World's 15-minute crypto markets + Pyth prices: wallets that trade ahead of the underlying price move (latency edge, not news edge) |
| Anomaly, calibration, fair value (`anom`, `est`) | World + Polymarket + Kalshi |
| News clock (public moment) | Polymarket + Kalshi price jumps + GDELT |

Kalshi has no wallet data, so it never trains wallet-level models. The 15-minute crypto markets are kept out of the informed-flow model, because their dominant pattern (fast bots reacting to BTC price) would swamp the news-driven pattern that model exists to find.

### 14.2 Model list

| Model | Name | Type | Day-one source of truth | Output | Where used |
|---|---|---|---|---|---|
| Informed-flow classifier | `uf` | LightGBM binary | Pre-trained on Polymarket resolved markets (wallet-level trades on Polygon) | P(informed) per fill | Unusual flow, Radar, Signal detail |
| Market anomaly detector | `anom` | Robust z-scores + Isolation Forest per market/category | Unsupervised, no labels needed | anomaly score | Volume anomaly signal, The Current pulses |
| Wallet-link classifier | `link` | LightGBM on wallet pairs, then Leiden community detection | Weak labels: direct funding, shared deposit addresses, round-trips | P(same owner), entity ids | Entity engine, Constellation |
| Wallet style clustering | `style` | HDBSCAN on behaviour vectors, labelled by an LLM from cluster stats, reviewed by a human | Unsupervised | style label | Wallet profile, DNA glyph, filters, discounts |
| News matcher | `news` | Embedding retrieval + `claude-haiku-5-5` verification | Zero-shot | matched news + timestamp | No-news component, lead time, grading |
| Cross-venue matcher | `xmatch` | Embedding retrieval + LLM rules comparison | Zero-shot | match + rules diff | Cross-venue gap, news clock |
| Tell estimate (fair value) | `est` | Calibrated logistic regression stacking market price, lean, external price, model flow, category priors | Trained on Polymarket outcomes | probability | Market page, Fair-value gap |
| Perps trader skill | `pskill` | Bayesian shrinkage of risk-adjusted returns (Sharpe-like per trade, drawdown penalty) | Statistical | skill, followability | Perps leaderboards, alerts |
| Liquidation cascade risk | `cascade` | Structural simulation over the liquidation map, then GBM correction once labels exist | Structural from day one | P(cascade within X%) | Perps signals, landscape |

### 14.3 Informed-flow model (`uf`) in detail

**Training data (day one):** Polymarket's resolved markets and trades with wallets, plus Polymarket/Kalshi price history to set the news clock.

**Unit:** one taker fill.

**Label** `informed = 1` when all of these hold:

1. the position is in the direction of the eventual resolution
2. the fill happened ≥ 60 minutes before the **public moment**: the earliest of a matched news timestamp or an external price jump (≥ 15¢ within 10 min on Polymarket/Kalshi)
3. the market moved ≥ 20¢ toward the outcome between the fill and resolution

Otherwise the label is 0. Markets with no detectable public moment (gradual drift) are excluded from training.

**Features** (all computable on World too, same names as `trade_features`):

- size: `size_vs_liquidity`, `surprise`, `price`
- wallet: `wallet_age_hours`, `wallet_prior_trades`, `entity_skill_pct`
- funding: `funded_minutes_before`, `funder_entity_skill_pct`
- market: `category`, `hours_to_resolution`, `knowability`
- context: `news_hits_24h`, `vol_zscore_1h`, `concurrent_entity_wallets`, `ext_price_gap`

**Transfer to World:**

- drop venue-specific features
- recalibrate probabilities with isotonic regression on World graded signals as they arrive
- fine-tune (continue boosting) on World labels once there are ≥ 500 labelled fills

**Metrics:**

- precision at score ≥ 0.75
- AUC
- Brier score
- the median lead time of true positives, as a product metric

**Explainability:** SHAP values per prediction are stored as `reasons_model` and shown in the score drawer beside the rules points.

### 14.4 Wallet linking (`link`) in detail

Candidate pairs, so we don't score all pairs:

- direct transfers
- a shared funder within 24h
- shared deposit addresses at an exchange (the same deposit address receives from both wallets)
- co-trading the same market within 60s
- similar priority-fee and compute-budget patterns

**Pair features:**

- transfer count and volume between the pair
- the funder's identity and age
- time-gap distributions
- co-trade rate
- category overlap (Jaccard)
- active-hours histogram similarity
- fee-pattern similarity
- whether both wallets are fresh

**Weak labels:**

- positive: direct funding where the funded wallet's first action follows within 10 min; circular transfers
- negative: random pairs in the same market with no shared funder

**Entities:** edges with P ≥ 0.8 go into a graph, Leiden community detection forms entities, and entity confidence is the mean edge confidence. Exchange, bridge and maker wallets are excluded from linking, because they would merge everyone.

### 14.5 Training and serving pipeline

```
ClickHouse trade_features ──► export Parquet (time window) ──► train (Python job, weekly)
     ▲                                                              │
     │ labels from grader                                           ▼
     │                                                 evaluate: time holdout + recent World graded
     │                                                              │
     │                                                  register in Postgres `models` (shadow)
     │                                                              │
ml-service (FastAPI) ◄── load artifact (ONNX / LightGBM txt) ◄── promote to live if better
     │
     └── /score/uf (batch of fills) /score/link /score/anom /estimate
```

- **Latency target:** p95 < 50 ms per batch of 32 fills for `uf`. ONNX Runtime keeps it fast.
- **Shadow mode:** a new version scores in parallel for 48h; its scores are stored but not displayed.
- **Drift monitoring:** daily population stability index (PSI) per feature; an alert fires if PSI > 0.2.
- **Model cards** are generated as Markdown and JSON from the registry and rendered at `/models/{name}`.

### 14.6 LLM usage rules

- LLMs **never** produce numbers or decide scores. They classify (news match yes/no, market sub-type), rephrase templates and write briefs from structured data.
- Every LLM output that cites a fact must link to the record it came from; briefs are generated with structured context and checked by a validator for numbers that aren't in the context.
- Prompts and outputs are logged with the model id for audit.

### 14.7 When the model takes over the headline score

Once `uf` has ≥ 300 graded World signals and beats the rules on precision at equal recall for two consecutive weeks, the headline score becomes `0.5 · rules + 0.5 · (100 · model_prob)`. The weights are learned later. This is announced on the model page.

---

## 15. Settlement Watch

For every World market, the rules text is parsed (LLM extraction + human review queue) into a **settlement spec**:

```json
{ "kind": "price_threshold", "feed": "pyth:SOL/USD", "op": ">=", "value": 250,
  "at": "2026-12-31T23:59:00Z", "window": "close" }
```

Other kinds: `sports_result` (team, match id, counting regulation time or extra time), `award_winner`, `official_announcement` (source URL pattern), `rate_decision`, `manual`.

**Checks after** `determine_outcome`**:**

| Status | Meaning |
|---|---|
| **Verified** | Evidence agrees with the on-chain outcome |
| **Inconclusive** | Evidence is missing or ambiguous; needs a manual review |
| **Mismatch** | Evidence contradicts the on-chain outcome. Raise signal #13 and alert subscribers |
| **Late** | Not resolved within the grace period after `resolves_at` (signal #14) |
| **Pending** | Not yet due |

**Evidence sources:**

- Pyth historical prices for crypto markets (Phase 0)
- a results API for sports (Phase 1)
- an official URL plus archived snapshot for announcements (Phase 1)

Each check stores its evidence, links to the snapshot, the resolution transaction and its signer, and the resolution delay.

---

## 16. Signal Ledger (public grading on Solana)

### 16.1 Commit

- Every 60 seconds, collect the `payload_hash` of each signal fired in the window.
- Build a Merkle tree (sha256, sorted pairs) and write the **root** in a Memo program transaction from Tell's ledger wallet. Memo format: `tell:v1:batch:{id}:root:{hex}:n:{count}`.
- Store per-signal proofs in `ledger_proofs`.
- **Cost:** one transaction per minute, about 43k transactions a month at base fee. That's a few SOL a year; negligible.
- Signals are displayed to users only after their batch is **submitted** (adding at most a minute of delay is acceptable). For the hackathon, display immediately and commit within the minute.

### 16.2 Verify (public)

The `/ledger` page and `GET /v1/ledger/signals/{id}` return:

- the canonical payload
- the hash
- the Merkle proof
- the batch transaction signature and slot

A small open-source verifier (`packages/ledger-verify`, which also runs in the browser) recomputes the hash, checks the proof against the on-chain memo, and confirms the batch slot is earlier than the public moment.

### 16.3 Grading rules

| Signal family | Correct when |
|---|---|
| Directional (unusual flow, cluster, smart move, divergence, late entry, whale) | The market resolves in the signal's direction. Also store `price_move` and `lead_minutes`. |
| Pre-news timing | Retroactive; graded as informational, not counted in the hit rate |
| Volume anomaly | Within 24h, a price move ≥ 10¢ or a news match occurs |
| Cross-venue gap | The gap closes by ≥ 50% within 24h |
| Perps directional (whale open, skilled move, conviction) | Mark price moves ≥ 1 ATR in direction within the signal's horizon (default 24h) |
| Cascade risk | Liquidations ≥ $X occur within the horizon |
| Settlement | Not graded; it's evidence |

The ledger page shows:

- hit rate by type, category and score band
- calibration (score band vs hit rate)
- median lead time
- the **Receipts Wall** (§22.9)

---

## 17. Perps intelligence

**Venues:** Drift, Jupiter Perps, Phoenix (confirm Phoenix perps). Ingest positions, fills, liquidations, funding and oracle prices, and normalise them to the `perps_`* tables.

What users get:

| Intelligence | Description |
|---|---|
| **Trader skill ranking** | `pskill`: risk-adjusted returns with shrinkage; max drawdown, consistency, leverage habits, win/loss asymmetry |
| **Followability score** | Can you realistically follow this trader? Holding-time distribution (long holds are followable, scalps are not), position size vs market depth, and **edge decay**: the average P&L if you entered 1, 5 or 30 minutes after them |
| **Follow alerts** | A tracked trader opens, adds to, cuts or closes a position, with size, leverage and liquidation price. Alerts only; nothing executes. |
| **Positioning by tier** | Net long/short for top-decile vs the crowd, per market; divergence flagged |
| **Liquidation map** | The price × size heatmap of open positions' liquidation prices, plus the cascade-risk score |
| **Whale tracker** | The largest open positions: entry, uPnL, distance to liquidation, entity link |
| **Unusual perps flow** | Large leveraged opens from fresh wallets or before scheduled events (unlocks, listings, rate decisions) |
| **Funding and premium** | Funding and mark-vs-oracle premium across venues; extremes and cross-venue spreads |
| **Crowding / squeeze risk** | One score combining lopsided OI, funding extremes and nearby liquidation walls |
| **Prediction market ↔ perps link** | Same-entity conviction across modules (signal #19); fair value of World crypto markets from perps/Pyth price and implied volatility (signal #20) |

**Fair value for crypto threshold markets:** P(S_T ≥ K) ≈ N(d₂) with d₂ = [ln(S/K) − σ²T/2] / (σ√T), where S is the Pyth spot, σ the realised or implied volatility (a perps-based realised-vol estimator for v0), and T the time to expiry. Worked example: a BTC market with strike $110k, spot $98,140, 27 days to expiry and 48% volatility gives about 17¢.

---

## 18. Watchers (AI analysts) and alerts

### 18.1 Alerts

- **Rule builder.** Conditions over the signal schema, e.g. `type in [...] AND score ≥ 85 AND (market in watchlist OR entity = E-0412)`, plus price-cross and resolution rules.
- **Channels:** in-app, email, Telegram bot, Discord webhook, generic webhook (signed with HMAC-SHA256 in the `X-Tell-Signature` header).
- **Cooldowns** per rule, a digest mode (hourly or daily), and a delivery log with retries (exponential backoff, at most 5).
- **Free tier:** alerts delayed 15 minutes, 3 rules, in-app and email only.

### 18.2 Watchers

A Watcher is a plain-language instruction compiled into a structured job: *"Tell me when skilled wallets start buying NO on any Fed market, and send a short brief every morning on award markets."*

- **Compiler:** an LLM turns the instruction into `compiled` JSON (alert rules + scheduled brief queries). The user sees the compiled rules in plain English and confirms them.
- **Runner:** alert parts use the alert engine; brief parts run on schedule, query the API, and generate a brief with `claude-sonnet-5-5` from structured results, citing every signal.
- **Watchers can't trade, sign, or call anything outside Tell's read-only API.**

---

## 19. API, WebSocket, webhooks and MCP

### 19.1 REST (`/v1`, JSON, API-key auth via `Authorization: Bearer tell_live_…`)

| Endpoint | Description |
|---|---|
| `GET /v1/markets?status=&category=&sort=` | Markets with price, volume, lean, disagreement, signal count |
| `GET /v1/markets/{id}` | Market detail, rules, settlement spec, external matches |
| `GET /v1/markets/{id}/candles?tf=1m\|5m\|1h` | Candles |
| `GET /v1/markets/{id}/fills?since=&min_usd=` | Fills with wallet, skill and entity |
| `GET /v1/markets/{id}/holders` | Holders, concentration |
| `GET /v1/signals?type=&min_score=&market=&since=` | Signals (free tier: `public_at <= now`) |
| `GET /v1/signals/{id}` | Full signal with reasons, model explanation, proof |
| `GET /v1/wallets/{address}` | Profile: scores, style, DNA, entity, positions |
| `GET /v1/wallets/{address}/trades` | Trade history |
| `GET /v1/entities/{id}` | Entity with members, evidence edges, scores |
| `GET /v1/entities/{id}/graph?depth=2` | Graph JSON for the Constellation |
| `GET /v1/leaderboards?category=&rank_by=skill\|pnl` | Leaderboards |
| `GET /v1/settlements?status=` | Settlement checks |
| `GET /v1/ledger/signals/{id}` | Payload, hash, proof, batch transaction |
| `GET /v1/models` / `GET /v1/models/{name}` | Model cards and live metrics |
| `GET /v1/perps/markets` / `GET /v1/perps/positioning?market=` / `GET /v1/perps/liquidations/map?market=` / `GET /v1/perps/traders/{wallet}` | Perps |
| `GET /v1/pulse?range=24h` | Precomputed Pulse payload (all modules in one call) |
| `GET /v1/replay?market=&from=&to=` | Event stream for Tell Replay |

Pagination is cursor-based. Rate limits are per plan, with `X-RateLimit-*` headers. The OpenAPI spec is generated from the Zod schemas.

### 19.2 WebSocket (`wss://api.tell…/v1/stream`)

Channels:

- `signals` (filterable)
- `fills:{market}`
- `market:{id}` (price, lean)
- `flows` (aggregated stream data for The Current, every 1s)
- `perps:{market}`
- `status` (lag, model versions)

Messages use the bus event envelope.

### 19.3 MCP server

Tools for AI agents, all read-only:

- `search_markets`
- `get_market`
- `get_signals`
- `explain_signal`
- `get_wallet`
- `get_entity_graph`
- `get_leaderboard`
- `verify_signal`
- `get_perps_positioning`

It's packaged as `packages/mcp` and runs over Streamable HTTP with API-key auth.

---

## 20. Design system

### 20.1 Brand

- **Mark:** a price chart reduced to two bars and a dot.
  - The tall bar is the price jumping when news lands; the short bar is where it ends up.
  - The teal dot sits at that final level but earlier: someone who already knew.
  - It also reads as a T whose left arm broke off into the dot.

  The bars are square-cut and the dot is the only curve.
- **Geometry** (32-unit grid): bars 5 units thick, path `M14 5.5h13v5h-8v17h-5z`; dot `circle(7.5, 8, r 3.5)`.
- **Wordmark:** `tell`, lowercase, Space Grotesk SemiBold, tracking −2%. In the lockup, the `l` height equals the mark's bar height, the baselines align, and the gap between the arm and the word is one dot width.
- **Rules:**
  - the dot is always teal and always left of the stem, level with the arm
  - clear space is one dot width
  - minimum size is 16 px for the mark, and below 24 px the app icon is used instead
- **Brand files:** `~/dev/tell-brand/`:
  - `logo/tell-logo-on-light.svg`, `logo/tell-logo-on-dark.svg`, plus PNGs
  - `logo/tell-logo-black-bg.*`
  - `logo/tell-profile-picture.*`
  - `tell-twitter-banner-dark.png` / `tell-twitter-banner-light.png`

  Copy them into `apps/web/public/brand/`.
- **Tagline:** "Every market has a tell." In display contexts, "tell." is set in teal.

### 20.2 Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F3F5F7` | `#0B0F14` | Page |
| `--surface` | `#FFFFFF` | `#121820` | Cards, panels |
| `--surface-2` / `-3` | `#EDF1F4` / `#E3E8ED` | `#18202A` / `#212B37` | Insets, hover |
| `--fg` / `-2` / `-3` | `#101820` / `#4B5866` / `#6E7A87` | `#E6EBF0` / `#A0ABB8` / `#7D8A99` | Text |
| `--line` / `-2` | `#DAE0E6` / `#C3CBD4` | `#222C38` / `#323E4D` | Borders |
| `--accent` (tell teal) | `#0F766E` | `#2DD4BF` | Signals, the tell, focus, brand dot |
| `--yes` | `#2563EB` | (lighter blue, validate) | YES |
| `--no` | `#D33F4C` | `#FF6B78` | NO |
| `--heat-1/2/3` | `#FBE7BD` / `#F0A02A` / `#C2410C` | amber scale | Heat, score intensity |
| `--good` / `--warn` / `--crit` | `#0A7F37` / `#8F5A00` / `#C22F3C` | `#45CF7B` / `#F2B13C` / `#FF6B78` | Status only (with icon + label) |
| `--ctx` | `#9AA3AE` | `#5E6A78` | Crowd, context series |

**Fonts:**

- Space Grotesk (display, 500–700)
- Inter (UI and body, 400–700)
- JetBrains Mono (numbers, addresses, data)

Use `font-variant-numeric: tabular-nums` everywhere digits align.

### 20.3 Colour grammar (never break it)

- **Teal** = a signal or tell (and the brand).
- **Blue** = YES; **red** = NO.
- **Amber** = heat or intensity.
- **Grey** = the crowd or context.
- Status colours are only for status, always with an icon and a label.

### 20.4 Number formatting

- **Prices** in cents (`9¢`, `62¢`); 0.5¢ resolution below 1¢.
- **USD:** `$4,797`, `$1.2M`.
- **Addresses:** `9fQ…k2` with a Wallet DNA glyph beside them; copy on click.
- **Times** in UTC with local time on hover; relative times in feeds ("2m ago").
- **Percent:** one decimal below 10%, none above.

### 20.5 Accessibility

- WCAG AA contrast in both themes.
- Every chart has a table view and an `aria-label` stating its takeaway.
- Keyboard: `⌘K` search; arrow keys in feeds and charts; `Esc` closes the drawer.
- `prefers-reduced-motion` turns particles and pulses into static states.

---

## 21. The interaction model: Read it, See it, Prove it

Every insight is told twice, **as a sentence and as a scene**, and both lead to proof.

- **Read it:** the plain-English sentence, for scanning.
- **See it:** an interactive visual of the same event, for understanding.
- **Prove it:** the transactions, Merkle proof and evidence, for trust.

**Two-way linking.** Hovering a sentence highlights its marks in the visual; hovering or clicking a mark highlights its sentence. This is implemented with a shared selection store (Zustand) keyed by entity ids (`signal:S-88213`, `wallet:9fQ…k2`, `market:…`, `entity:E-0412`). Every visual and text component subscribes to it.

**The drawer.** Clicking any wallet, market, entity or signal anywhere opens the right-side context drawer without leaving the page. Two drawers can be pinned to compare.

**Rules:**

1. The content is new; the chart forms are familiar or built on a known metaphor.
2. Every chart's headline states its takeaway ("Smart money disagrees most on these 5 markets"), not its type.
3. One encoding per channel per chart.
4. A "How to read this" hint the first time a visual is seen, stored per user.
5. Motion only for new events. Stillness means nothing happened.
6. Every visual has a table view.

---

## 22. Interactive visual elements

Each element lists its purpose, data, encoding, interactions, text twin, implementation and where it's used. Performance budget: 60 fps on a 2020 laptop, initial render under 300 ms after data arrives.

### 22.1 The Current (live money-flow map): Pulse hero

- **Question:** where is money flowing right now, and from whom?
- **Metaphor:** a river (an animated Sankey).
- **Data:** `flows` WebSocket channel, aggregated every second as `[{from_tier, market_id, outcome, usd_1h, usd_1m, flagged}]`.
- **Encoding:**
  - Left: four wallet streams (Top-skill, Skilled, Crowd, Fresh wallets).
  - Right: the top 8–12 markets by flow plus an "Other" bucket.
  - Stream width is USD in the last hour.
  - Particles move along streams, with speed and density following the last-minute flow.
  - Particle colour is blue for YES and red for NO.
  - A **flagged stream turns teal** and its market pulses once.
- **Interactions:**
  - Hover a stream for a tooltip ("Fresh wallets → Anora YES · $9.1k in 1h · 3 wallets").
  - Click a stream to filter the Live Brief.
  - Click a market to open the drawer.
  - The Time Ribbon drives its time.
- **Text twin:** the Live Brief.
- **Implementation:** d3-sankey for the layout; PixiJS (WebGL) for particles, at most 3,000 particles; SVG overlay for labels; layout recomputed every 10s with eased transitions.
- **Used in:** Pulse; Market page (single-market version: tiers → YES/NO).

### 22.2 Live Brief: the text twin of The Current

- A feed of signal sentences, newest first. Each item has:
  - a score badge
  - market and wallet chips (each chip with its DNA glyph or mini price)
  - a 40 × 16 px "tell moment" sparkline with the bubble
  - the funding trail (`exchange → 4xT → 9fQ → market`)
- Hovering highlights the matching stream and market in The Current. A "Since you were away" digest sits at the top for returning users.
- **Implementation:** a virtualised list (TanStack Virtual); items stream in from the WebSocket with a short slide-in.

### 22.3 Time Ribbon (global rewind)

- **Question:** what did the dashboard look like at 18:42?
- **Encoding:** a 24h (or 1h/7d) strip of hourly activity bars with signal markers; a "LIVE" handle at the right.
- **Interactions:**
  - Drag the handle to rewind; every Pulse module re-renders at that time.
  - Click a signal marker to jump to it.
  - Press `L` to return to live.
- **Implementation:**
  - a global `asOf` in the selection store
  - modules fetch `/v1/pulse?as_of=` (precomputed 1-minute snapshots in ClickHouse for 7 days)
  - The Current replays `flows` history

  This is the demo moment.

### 22.4 Signal of the Hour / Trade-Bubble Price Chart

- **Question:** what happened in this market, and who moved it?
- **Encoding:**
  - price line (YES price)
  - each fill as a bubble: area ∝ USD, colour = side, ring thickness = wallet skill percentile
  - flagged fills glow teal
  - vertical markers for news, signals and resolution
  - a shaded band for the lead time between the first signal and the news
- **Interactions:**
  - zoom and pan
  - hover a bubble for wallet, size, price and skill
  - click to open the wallet drawer
  - toggle filters by tier (only skilled, only fresh)
  - a ▶ Replay button
- **Implementation:** Lightweight Charts for the price; a custom Canvas series for bubbles; markers API for events.
- **Used in:** Pulse hero (Signal of the Hour), Market page, Signal detail.

### 22.5 Tell Replay

- **Question:** watch the tell happen.
- **Encoding:** the Trade-Bubble chart plus a holders panel, signals panel and The Current (single-market), all driven by a scrubber with play, pause and 1×/10×/60× speed.
- **Interactions:**
  - scrub; jump to signals
  - share a link with the timestamp (`#t=…`)
  - auto-play on public signal pages
- **Implementation:** `/v1/replay` returns an ordered event list; a client-side reducer rebuilds state at time t (with snapshots every N events for fast seeking).

### 22.6 Entity Constellation (wallet cluster explorer)

- **Question:** who is connected to whom, and how did money move?
- **Encoding:**
  - **Nodes:**
    - wallets: circles sized by volume, filled with their skill colour, carrying the DNA glyph at higher zoom
    - exchanges and bridges: squares
    - markets: hexagons
  - **Edges:**
    - funding: directed, width = amount, animated dashes when recent
    - co-trading: dotted
    - model-inferred links: dashed, labelled with probability
  - Clusters get soft convex-hull backgrounds per entity.
- **Interactions:**
  - click a node to expand its neighbours (1 hop)
  - shift-click for multi-select
  - **time slider** to watch the cluster form over time
  - **path highlight** between two nodes ("how is A connected to B?" via shortest path)
  - lasso to create an entity in a Case
  - right-click for a context menu (open profile, pin to case, hide, label)
  - layout toggle: force or hierarchical (funding flows left to right)
- **Text twin:** the evidence list. Each edge has a sentence: *"4xT…pQ sent 4,990 CASH to 9fQ…k2 at 16:33, 2 minutes after receiving 5,000 USDC from an exchange hot wallet."* Hovering an evidence line highlights its edge.
- **Implementation:** Graphology + Sigma.js (WebGL), ForceAtlas2 in a Web Worker, node programs for the glyph images. Data from `/v1/entities/{id}/graph`. Handles 20k nodes and 50k edges.
- **Used in:** Linked wallets page (full screen), Signal detail (embedded, depth 1), Cases, Pulse teaser ("5 wallet groups moving money now").

### 22.7 Funding Trail (Sankey)

- **Question:** where did this wallet's money come from?
- **Encoding:** a left-to-right Sankey of `source (exchange/bridge) → intermediate wallets → this wallet → markets`, with link width = USD, and a teal path for the flagged trade.
- **Interactions:** hover for amounts and timestamps; click a node to open the drawer; switch to the Constellation view.
- **Used in:** Signal detail, Wallet profile, Entity page.

### 22.8 Wallet DNA glyph

- **Question:** what kind of trader is this, at a glance?
- **Encoding:** a small radial glyph (16–64 px) with 8 spokes:
  1. category mix (the dominant category sets the hue of the inner ring)
  2. typical entry price (cheap = long spoke)
  3. typical size
  4. holding time
  5. win rate vs implied
  6. lead time before news
  7. activity hours (a notch at the dominant hour)
  8. freshness

  The outer ring's thickness is skill percentile. The shape is deterministic, so the same wallet always looks the same, and similar wallets look similar.
- **Interactions:** hover shows a legend with each spoke's value in words; click opens the profile.
- **Implementation:** a pure SVG component from the `wallets.dna` JSON; cached as data-URI images for Sigma nodes.
- **Used in:** next to every address across the app.

### 22.9 Receipts Wall

- **Question:** is Tell actually right?
- **Encoding:** a grid like a contribution graph. Each square is one graded signal in time order (columns are days): teal-green for correct, red for incorrect, grey for void or pending. Intensity is score band.
- **Interactions:**
  - hover for the signal sentence and grade
  - click for the ledger receipt (hash, proof, transaction)
  - filter by type, category or model version
- **Used in:** Pulse (trust strip), Ledger page, Model cards.

### 22.10 Tug of War (disagreement ropes)

- **Question:** where does smart money disagree with the price?
- **Encoding:** one row per market on a 0–100¢ track: a grey crowd marker at the market price, a teal marker at the smart-money lean, and the rope between them shaded. Rows are ranked by rope length, labelled "Market 22¢ · Smart money 41¢".
- **Interactions:** hover shows the wallets behind the lean; click opens the Market page.
- **Used in:** Pulse, Markets explorer (column), Market page.
- **Perps version:** skilled vs crowd net positioning per asset.

### 22.11 Market Heat (treemap)

- **Question:** where is the action?
- **Encoding:** rectangles sized by 24h volume and grouped by category, with a labelled colour switch: unusual-flow heat (amber scale), price change (blue/red diverging) or disagreement.
- **Interactions:** hover for a summary; click to open the market; zoom into a category.
- **Implementation:** visx treemap with squarify.

### 22.12 Resolution Clock

- **Question:** what settles soon, and which way does smart money lean?
- **Encoding:** a 48h radial dial (12 o'clock = now, clockwise = time to resolution). Markets are dots on the rim, coloured by lean (blue/red, intensity = confidence), with the Settlement Watch status icon.
- **Interactions:** hover for details; click to open the market; switch to a list view.

### 22.13 Signal Activity Strip and Radar Beeswarm

- **Pulse:** a thin 24h bar strip (signals per hour, darker = higher score) above the feed.
- **Radar (power view):** a beeswarm (x = time, y = score, colour = type, size = USD) with brushing to filter the table below. It's optional; the table is the default view.

### 22.14 Holder Composition

- **Question:** who holds this market?
- **Encoding:**
  - a circle-packing chart of holders (size = position, grouped by tier or entity, coloured by outcome)
  - a concentration readout ("top 5 hold 61% of YES")
  - a Lorenz curve in the details
- **Used in:** Market page.

### 22.15 Flow Streamgraph

- **Question:** who has been buying YES vs NO over time?
- **Encoding:** a stacked area by wallet tier, YES above the axis and NO below.
- **Used in:** Market page.

### 22.16 Skill-vs-Luck Funnel

- **Question:** is this wallet skilled or lucky?
- **Encoding:** ROI vs number of resolved markets, with 95% bands that narrow as n grows. Wallets outside the band to the upper right are skilled.
- **Used in:** Leaderboards (power view), Research.

### 22.17 Activity Heatmap and Entry-Timing Scatter

- **Activity heatmap:** hour × weekday grid of a wallet's trading. It hints at time zone and routine and makes pre-news bursts obvious.
- **Entry-timing scatter:** hours before resolution vs entry price, coloured by win or loss.
- **Used in:** Wallet profile.

### 22.18 Settlement Swimlanes

- **Encoding:** lanes for Evidence, Oracle/price feed, On-chain resolution and Tell check, on one timeline, with the delay highlighted.
- **Used in:** Settlement page, Market page (resolved).

### 22.19 Liquidation Landscape (perps)

- **Encoding:** a heatmap of price (y) × time (x), with intensity = liquidation USD at each level. The current price is a line; walls are labelled with size. A side histogram shows liquidations by price.
- **Interactions:** hover a level for the size and number of positions; click to see the positions at that level.
- **Implementation:** Canvas, or deck.gl for long ranges.

### 22.20 Co-holding Network

- **Question:** what else do these wallets hold?
- **Encoding:** markets as nodes, with edge weight = shared skilled holders.
- **Used in:** Research, Market page ("Smart money here also holds…").

### 22.21 Calibration Plot

- **Encoding:** a reliability diagram (predicted vs actual), with bins sized by count.
- **Used in:** Research (market calibration by category), Ledger (score band vs hit rate), Model cards, Wallet profile.

### 22.22 Case Board

- **Encoding:** a split view: a pinned Constellation on the left; a timeline of pinned events and notes on the right; an evidence export (PDF/JSON) with ledger proofs.
- **Used in:** Cases.

### 22.23 Standard analytics components

KPI tiles with sparklines, data tables (sortable, column chooser, CSV export, sticky headers), line and area charts with a crosshair tooltip, bar charts, sparklines and status pills. Shared rules:

- 2px lines
- rounded data ends on bars
- recessive grid
- direct labels for ≤ 4 series
- a table toggle on every chart

---

## 23. Pages and screens

**App shell (every page):**

- Top bar:
  - logo
  - `⌘K` search (markets, wallets, entities, signals, transactions)
  - live status ("0.6s behind chain")
  - alerts
  - connect wallet (read-only sign-in)
- Left navigation grouped by job: Discover, Verify, Learn, Yours, Perps, Build.
- Right context drawer.
- Bottom status bar: source freshness and model versions.

### 23.1 Pulse (`/`)

The landing dashboard: what's happening, what deserves a look, and whether you can trust it. Layout on wide screens:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◀ TIME RIBBON: last 24h ▁▂▃▅▂▁▃▇▅▂ ● ● ◉ ●                    [1h 24h 7d] LIVE │
├──────────────────────────────────────────────────────────────────────────────┤
│ SINCE YOU WERE AWAY: 3 high-score signals · 2 of your markets moved · Brief ›│
├──────────────────────────────────────────────────────────────────────────────┤
│ KPIs: World vol 24h · Signals 24h (≥80) · Smart-money flow · Perps OI Δ · Liqs │
├───────────────────────────────────────────────┬──────────────────────────────┤
│ THE CURRENT (live money flow)                 │ LIVE BRIEF (text twin)       │
├───────────────────────────┬───────────────────┴──────────────────────────────┤
│ SIGNAL OF THE HOUR        │ TUG OF WAR: where smart money disagrees          │
│ (trade-bubble + ▶ Replay) │                                                  │
├───────────────────────────┴──────────────────┬───────────────────────────────┤
│ MARKET HEAT (treemap)                        │ PERPS PULSE: tier positioning,│
│                                              │ liquidation landscape (mini), │
│                                              │ funding, whale moves          │
├────────────────────────┬─────────────────────┴────┬──────────────────────────┤
│ RECEIPTS WALL          │ RESOLUTION CLOCK         │ WALLET GROUPS ON THE MOVE│
├────────────────────────┴──────────────────────────┴──────────────────────────┤
│ TRUST STRIP: ledger hit rate 30d · models (versions, live precision) ·        │
│ settlements verified/mismatch · data freshness                               │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Phone order:** Since-away → Live Brief → Signal of the Hour → Tug of War → Resolution Clock → Perps → links.
- **Data:** `/v1/pulse` (one precomputed payload, refreshed every 5s server-side) plus the `flows`, `signals` and `status` WebSocket channels.
- **Signed-out:** "Today in World" brief, with signals 15 minutes delayed.

### 23.2 Radar (`/radar`)

All live signals.

- Filters: type, score, category, entity, model-vs-rules disagreement.
- Default view: a table with score, sentence, market, wallet/entity, lead indicators and a mini bubble chart.
- Optional view: the beeswarm with brushing.
- Saved filters become alert rules in one click.

### 23.3 Signal detail (`/signals/{id}`, also as drawer)

- Header: sentence, score, model probability, status, ledger receipt.
- **Why this score:**
  - rules points table (component, value, points, evidence transactions)
  - model SHAP bars
- Trade-Bubble chart and Tell Replay.
- Funding Trail Sankey + Constellation (depth 1).
- Similar past signals and their grades.
- Grade (after resolution).

### 23.4 Markets explorer (`/markets`)

A table of World markets with columns:

- price + sparkline
- 24h volume
- signals
- Tug of War mini rope
- holders concentration
- resolves in
- settlement status
- external price (cross-ref)

Filters by category and status; the Market Heat treemap toggle is at the top.

### 23.5 Market page (`/markets/{id}`)

- Header: question, price, 24h change, resolves in, "Open in World ↗".
- Trade-Bubble chart (hero) with tier filters.
- Tug of War + smart-money lean history.
- Flow Streamgraph.
- Holder Composition.
- Signals on this market.
- Rules + settlement spec + Settlement Watch status.
- Cross-venue panel (Polymarket/Kalshi price for matched markets, with rules diff).
- Co-holding ("Smart money here also holds…").
- Fair value (crypto markets): Tell estimate vs price.

### 23.6 Leaderboards (`/wallets`)

- Ranked by skill (default) or by profit, per category.
- Columns: DNA glyph, skill percentile, n markets, ROI, Brier score, avg lead time, style.
- Funnel plot power view.
- A callout when the profit #1 wallet ranks low by skill.

### 23.7 Wallet profile (`/wallets/{address}`)

- Header: DNA glyph (large), skill by category, entity link, style label + generated style paragraph (from statistics, with a "how this was written" link).
- Charts: P&L line, calibration plot, category bars, activity heatmap, entry-timing scatter, Funding Trail.
- Tables: positions (open and closed), trades.
- Actions: Follow (alerts), add to Case.

### 23.8 Linked wallets / Entity (`/entities/{id}`)

- The full-screen Entity Constellation, with the evidence list, member table and entity scores.
- Path finder ("connect A and B").

### 23.9 Settlement (`/settlement`)

- Status counts.
- Table of checks.
- Settlement Swimlanes per market.
- Mismatch and late alerts.

### 23.10 Signal Ledger (`/ledger`)

- Receipts Wall.
- Hit rate by type, category and score band.
- Calibration plot.
- Batch list (transaction links).
- **Verify a signal:** paste an id; the in-browser verifier runs.

### 23.11 Research (`/research`)

- Market calibration by category.
- **Leakage index:** how often informed-looking entries happen per category.
- Return per dollar by entry price (long-shot bias).
- Funnel plot.
- Co-holding network.
- Model cards index.

### 23.12 Portfolio (`/portfolio`)

Read-only, for a connected wallet.

- World positions with P&L.
- Smart-money lean vs your side per position.
- Protective alerts (e.g. "skilled wallets turned against your position").

### 23.13 Alerts (`/alerts`), Watchers (`/watchers`), Cases (`/cases`)

As specified in §18 and §22.22.

### 23.14 Perps (`/perps`, `/perps/{market}`, `/perps/traders/{wallet}`)

- **Overview:** tier positioning ropes per asset, Liquidation Landscape, funding table across venues, whale tracker, skilled-trader moves feed, crowding scores.
- **Market:** price with liquidation levels, OI and funding history, positioning, top positions.
- **Trader:** skill, followability (edge-decay chart), positions, history, linked prediction-market activity.

### 23.15 Developers (`/developers`)

- API keys.
- Docs (OpenAPI, rendered).
- WebSocket playground.
- Webhook tester.
- MCP setup.

### 23.16 Models (`/models`, `/models/{name}`)

Model cards: version history, training data, offline metrics, live graded metrics, calibration plot, Receipts Wall filtered to the model.

---

## 24. Accounts, plans and onboarding

**Sign-in:** Sign-in with Solana (message signature only, no transactions) or an email magic link.

**Onboarding (3 steps):**

1. Pick interests (categories, perps assets).
2. Optionally connect a wallet for Portfolio.
3. Choose alert channels.

A 30-second guided tour of Pulse follows: Time Ribbon → The Current → a sentence ↔ stream link → a receipt.

| Plan | Price (suggested) | Includes |
|---|---|---|
| Free | $0 | Signals delayed 15 min, Pulse, market pages, 3 alert rules, ledger |
| Pro | $29/mo | Real-time signals, all alerts and channels, Watchers (3), Entity Explorer, Replay, perps |
| Team | $199/mo | 5 seats, Cases, exports, 20 Watchers, priority support |
| API | from $99/mo | REST/WS/webhooks/MCP, rate tiers |
| Integrity | custom | For venues: settlement monitoring, entity investigations, bulk exports |

Payment in USDC on Solana or by card.

---

## 25. Repository structure

```
tell/
├── PLAN.md                     ← this document
├── README.md
├── apps/
│   ├── web/                    Next.js app (all pages, visuals)
│   ├── api/                    Hono REST + WebSocket hub + webhooks
│   └── docs/                   (optional) developer docs site
├── services/
│   ├── ingest-stream/          Rust: Yellowstone gRPC → bus
│   ├── decoder/                Rust: fills, events, transfers
│   ├── ingest-batch/           TS workers: catalog, backfill, prices, news, external venues
│   ├── enricher/               TS: context + features
│   ├── entity-engine/          TS + Python (link model): funding graph, entities
│   ├── scoring/                TS: rules scores, signal emission
│   ├── ledger/                 TS: Merkle batching, memo commits
│   ├── grader/                 TS: resolutions → grades, labels
│   ├── settlement/             TS: settlement specs and checks
│   ├── alerts/                 TS: rules, delivery
│   ├── watchers/               TS: compile and run Watchers
│   └── ml/                     Python: training jobs + FastAPI serving
├── packages/
│   ├── schemas/                Zod schemas (source of truth) → JSON Schema → Rust/Python
│   ├── db/                     Drizzle (Postgres) + ClickHouse migrations
│   ├── ui/                     design system: tokens, components (shadcn-based)
│   ├── viz/                    all visual elements (§22), Storybook stories
│   ├── ledger-verify/          open-source verifier (browser + Node)
│   ├── sdk/                    TypeScript API client
│   └── mcp/                    MCP server
├── infra/
│   ├── docker-compose.yml      local: ClickHouse, Postgres, Redis, Redpanda
│   ├── terraform/              (v1) cloud resources
│   └── grafana/                dashboards
├── fixtures/
│   ├── golden-tx/              hand-labelled World transactions for decoder tests
│   └── replays/                recorded bus streams for backtests and demos
└── scripts/                    backfills, seeding, demo data
```

**Environment variables** (`.env.example`):

```
GEYSER_ENDPOINT=  GEYSER_TOKEN=  RPC_URL=
SUBSTREAMS_ENDPOINT=  SUBSTREAMS_API_TOKEN=
WORLD_PROGRAM_ID=prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM
WORLD_CATALOG_URL=https://markets-api-proxy.world-xyz.workers.dev/api/v1/markets
CASH_MINT=  USDC_MINT=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
DATABASE_URL=  CLICKHOUSE_URL=  REDIS_URL=  BUS_URL=
LEDGER_KEYPAIR_PATH=            # funds memo commits only; never holds user funds
PYTH_HERMES_URL=https://hermes.pyth.network
ANTHROPIC_API_KEY=  EMBEDDINGS_API_KEY=
GDELT_ENABLED=true  NEWS_API_KEY=
ODDS_API_KEY=  KALSHI_API_KEY=
TELEGRAM_BOT_TOKEN=  RESEND_API_KEY=  STRIPE_SECRET_KEY=
```

---

## 26. Build phases

### Phase 0: Hackathon cut (now → Tue Dec 8, 2026, 4pm ET)

The goal is to prove the core loop on World: **decode → score (rules + ML) → explain (sentence + scene) → commit → grade**, with Pulse as the face.

Today is Dec 5, so this is about three days. Cut ruthlessly and use recorded data where live data is thin.

| # | Task | Done when |
|---|---|---|
| 0.1 | Repo scaffold, docker-compose (ClickHouse, Postgres, Redis), schemas package | `pnpm dev` runs web + api + workers locally |
| 0.2 | Catalog sync + outcome mint list | All live World markets in Postgres |
| 0.3 | Fill decoder (TypeScript acceptable for speed) + golden set of 50 transactions | 100% match on the golden set |
| 0.4 | Backfill the last 30 days of World fills + Substreams events | Fills and resolutions in ClickHouse |
| 0.5 | Live stream via Yellowstone (or fast RPC polling as a fallback) | New fills appear within seconds |
| 0.6 | Transfers for the watch set + simple entity linking (direct funding + shared funder) | Entities for top wallets |
| 0.7 | Skill scores + smart-money lean | Leaderboard by skill renders |
| 0.8 | Rules unusual-flow score + 5 signal types (1, 2, 3, 4, 5) with sentences | Signals fire on history and live |
| 0.9 | `uf` v0.1: LightGBM trained on a Polymarket sample (a few thousand resolved markets), served via FastAPI | Model probability shown beside each signal, model card page |
| 0.10 | `anom` v0.1 robust z-score | Volume anomaly signal |
| 0.11 | Ledger: Merkle batching + memo commits on mainnet (devnet if funds are tight) + verify page | A signal's receipt verifies in the browser |
| 0.12 | Grader on resolved markets (backtest) | Receipts Wall populated from history |
| 0.13 | Settlement Watch for crypto markets via Pyth | Verified/Mismatch statuses |
| 0.14 | **Pulse:** Time Ribbon, The Current, Live Brief, Signal of the Hour, Tug of War, Receipts Wall, trust strip | Demo-ready on wide screens |
| 0.15 | Market page (Trade-Bubble chart + Tug of War + signals) and Signal detail (score breakdown + Replay + Constellation depth 1) | Click-through from Pulse works |
| 0.16 | Read-only API: `/v1/signals`, `/v1/markets/{id}`, `/v1/ledger/signals/{id}` + MCP with 3 tools | Curl and an MCP client work |
| 0.17 | Demo script, 3-minute video, submission write-up | Submitted before Dec 8, 4pm ET |

**Demo script (3 minutes):**

1. Pulse live: The Current flowing.
2. A teal stream fires, and the Live Brief sentence appears; hover it to link.
3. Drag the Time Ribbon back to a historic tell and watch fresh wallets pour into a long shot.
4. Open Signal detail: score breakdown, model probability, the Funding Trail into the Constellation.
5. Tell Replay shows the trade 4 hours before the news.
6. Open the receipt and verify it on Solana.
7. The Receipts Wall and model card: "graded in public, ML improving every week".
8. Close on the API and MCP.

**Fallbacks:**

- If live World flow is thin during judging, run the demo from a recorded replay (`fixtures/replays/`), clearly labelled "replay".
- If Geyser access is delayed, poll RPC every 2s.

### Phase 1: v1, daily-useful (suggested Jan → Feb 2027)

**Ingestion:**

- Rust ingest-stream and decoder
- Redpanda
- full World history backfill
- the finalized-commitment revert path

**Entities:**

- the `link` model v1 + Leiden
- the full Entity Constellation page with time slider and path finder

**Signals:**

- all prediction-market types 1–14
- news matcher (`news`) and news clock from Polymarket/Kalshi live prices
- cross-venue matcher (`xmatch`)

**ML:**

- weekly retraining pipeline, shadow mode, drift monitoring
- `style` clustering
- Wallet DNA everywhere

**Pages:**

- Radar, Markets explorer, Leaderboards with funnel, Wallet profile, Settlement (sports + announcements), Ledger, Research, Portfolio
- Alerts with Telegram, Discord, email and webhooks

**Perps v1:**

- ingestion for Drift and Jupiter Perps (Phoenix if confirmed)
- liquidation map, tier positioning, whale tracker, funding
- signals 15–18

**Product:** accounts, Free and Pro plans, onboarding tour, mobile layouts.

**Quality:** decoder golden set 200 transactions; load tests; status page.

### Phase 2: v2, the edge (suggested Mar → May 2027)

- Watchers and Cases, with evidence export.
- `est` (Tell estimate) and fair-value gap (signal #20); prediction market ↔ perps conviction (signal #19).
- Perps trader skill + followability with edge decay; `cascade` model v1 with labels.
- Model takes over the headline score where it has earned it (§14.7).
- Team, API and Integrity plans; developer portal; SDK.
- Co-holding network, Resolution Clock and the remaining Research visuals.

### Phase 3: later

- Add other Solana prediction venues to the product if users ask (the data model is venue-agnostic).
- Public signal pages for social sharing (Replay embeds).
- Venue integrity partnerships (settlement monitoring for World and others).

---

## 27. Testing and quality

| Area | Approach |
|---|---|
| Decoder | Golden set of hand-labelled transactions (`fixtures/golden-tx/*.json` with expected fills). CI runs on every change. Property tests: value conservation (outcome tokens and CASH balance out across parties, net of fees). |
| Scores | Unit tests per component; backtest harness replays history and reports signal counts, hit rates and lead times per version. Changing any weight requires a backtest report in the pull request. |
| ML | Time-split evaluation; leakage checks (feature timestamps ≤ trade time, asserted); model card generated in CI. |
| Sentences | Test that every number in a sentence exists in the payload; snapshot tests per signal type. |
| Ledger | Merkle proof round-trip tests; the verifier is tested against real devnet/mainnet commits. |
| API | Contract tests against the OpenAPI spec; rate-limit tests. |
| Web | Storybook for every visual with fixed fixture data; visual regression (Playwright screenshots) in light and dark; accessibility checks (axe); performance budgets (Lighthouse CI). |
| End to end | A replay fixture runs the whole pipeline in CI and asserts that a known signal fires with a known score. |

---

## 28. Operations, security and cost

### Observability

- **Metrics:**
  - ingest lag
  - decode rate and errors
  - fills per minute
  - signals per hour
  - model latency
  - WebSocket clients
  - alert delivery success
- **Alerts** fire when lag > 10s for 2 minutes, decoder error rate > 0.5%, a ledger batch fails, or a model falls back to rules-only.
- A public status page shows lag and source health.

### Security

- No user funds, no user keys. The ledger keypair holds only enough SOL for memo fees and lives in a secrets manager.
- API keys are stored hashed (argon2) with only the prefix visible; scopes and rate limits are per key.
- Webhooks are signed with HMAC; URLs are validated to prevent SSRF (no private IP ranges).
- LLM prompts treat market text, news text and user Watcher instructions as untrusted data; Watchers only get read-only tools.
- Dependencies are pinned; secret scanning runs in CI.

### Monthly cost estimate (v1)

| Item | Estimate |
|---|---|
| Geyser + RPC provider | $300–$1,000 |
| ClickHouse (cloud or a dedicated server) | $100–$500 |
| Postgres (managed) | $25–$100 |
| Workers and API hosting | $100–$300 |
| Vercel | $20–$100 |
| LLM + embeddings | $100–$500, depending on Watcher usage |
| Odds and news APIs | $0–$200 |
| Ledger memo fees | under $5 |

---

## 29. Trust, legal and ethics

- **Describe behaviour, never identity.**
  - Tell says "informed-looking flow", "a 2-hour-old wallet", "a group of linked wallets".
  - It never says "insider" about a person.
  - It never claims a real-world identity unless the wallet is publicly self-labelled or a known institution (an exchange hot wallet).
- **Entity links are probabilistic** and shown with their confidence and evidence.
- **Not financial advice.** A clear disclaimer, and no "buy" or "sell" recommendations. Venue links are neutral ("Open in World").
- **Corrections process:** a "report an error" link on every wallet and entity, reviewed within 72h. Mislinks are removed and logged.
- **Data:** only public on-chain data plus public news; no scraping of private data.
- **Settlement findings** are framed as "evidence disagrees with the on-chain outcome", with sources, never as accusations.
- **Check prediction-market and data regulations** in launch jurisdictions before taking payments.

---

## 30. Metrics

| Category | Metric | Target (90 days after v1) |
|---|---|---|
| Signal quality | Hit rate of signals with score ≥ 80 | > 60% |
| Signal quality | Median lead time of correct signals before the public moment | > 60 min |
| ML | `uf` precision at 0.75 on graded World signals | beats rules by ≥ 5 points |
| Data | p95 ingest lag | < 2s |
| Product | Weekly active users | 2,000 |
| Product | Signal → click-through to detail | > 25% |
| Product | Users with ≥ 1 alert rule | > 40% of signed-in users |
| Business | Free → Pro conversion | 3–5% |
| Trust | Ledger verifications per week | growing; any is good |

---

## 31. Risks and mitigations

| Risk | Mitigation |
|---|---|
| World changes its programs (upgradeable) or the catalog endpoint | Decoder driven by balance deltas (robust to instruction changes); program-upgrade alert; ask World for an official feed; cache the catalog |
| Thin World volume: few signals, few labels | Pre-train on Polymarket; show research views from history; recorded replays for demos; perps adds activity |
| False positives damage trust | Public grading, calibration display, a high default threshold, behaviour-not-identity language, a corrections process |
| Entity mislinks | Confidence thresholds, evidence shown, exclusion of exchange/maker wallets, manual review queue for high-visibility entities |
| Model leakage or overfit | Time splits, as-of features, shadow mode, promote only on recent World data |
| Geyser cost or outages | RPC polling fallback; two providers in v1 |
| Legal risk from "insider" framing | Language rules (§29), legal review before launch |
| Team bandwidth (hackathon) | The Phase 0 cut list; TypeScript decoder first; recorded replays |

---

## 32. Open questions

1. Will World provide an official market and resolution feed, or partner on settlement monitoring?
2. Confirm Phoenix's perps product, program IDs and account layouts; confirm the Drift and Jupiter Perps data APIs vs on-chain parsing.
3. Is CASH the only collateral on World, or do some routes settle in USDC?
4. Does World enable Token-2022 transfer hooks or fees on outcome mints, and when is the permanent delegate used?
5. Which Geyser provider gives the best price for the needed filters (program + many mints)?
6. Mainnet or devnet for ledger commits during the hackathon? (Mainnet is cheap and more credible.)
7. The final product name and domain ("Tell" is the working name).

---

## 33. Glossary

| Term | Meaning |
|---|---|
| **Tell** | A behaviour that gives away private information; also the product |
| **Fill** | One executed trade, rebuilt from balance changes |
| **Implied probability** | A YES price of 9¢ means the market puts the chance at 9% |
| **Edge** | Average return per dollar vs implied probability |
| **Skill** | Edge shrunk toward zero for small samples |
| **Smart-money lean** | The skill-weighted net position of top wallets, as a probability |
| **Disagreement** | Lean minus market price |
| **Entity** | A group of wallets judged to share an owner |
| **Knowability** | How much an outcome can be known before it's public |
| **Public moment** | The earliest of a matched news time or an external price jump |
| **Lead time** | Signal fire time to the public moment |
| **Merkle root** | One hash that commits to a batch of signal hashes |
| **Settlement spec** | The machine-readable form of a market's resolution rules |
| **Followability** | How realistically a trader can be followed, given holding time, size and edge decay |
| **Geyser / Yellowstone** | Solana's validator plugin interface and the gRPC stream built on it |
| **Substreams** | A streaming indexing framework; `world-predict` is the World package |
