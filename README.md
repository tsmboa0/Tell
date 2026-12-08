# Tell: intelligence for prediction markets and perps on Solana

**Every market has a tell.**

![Tell's homepage: every market has a tell](apps/web/public/press/tell-homepage.jpg)

In poker, a *tell* is a small behaviour that gives away what a player holds. Markets have tells too:

- **Apr 2026:** brand-new wallets made **\$484k** betting on a US–Iran ceasefire, starting 8½ hours before it was announced
- **Feb 2026:** fresh accounts netted about **\$1M** on Polymarket, hours before US strikes on Iran
- **Nov 2026:** 16 new wallets turned \$20k into **\$350k** before Jensen Huang's return to Nvidia

All three happened on-chain, in public, before the news. All three were spotted only after.

**Tell reads these tells as they land.** It reads every trade on **World** and **Polymarket** and every perps fill on **Jupiter**, **Phoenix** and **Velocity**, works out who is behind it, and how informed they are. Then it turns the flow into signals you can act on, each one hashed to Solana before its market resolves and graded in public.

Underneath: **80.8M** trades, **1.46M** wallets and **3 machine learning models** trained on Tell's own data.

## Deep Dive

### The problem

- **The money moves before the news, and it's spotted only after.** Analysts found each of the cases above after the fact.
- **Wallets are anonymous.** A proven trader, a lucky gambler and a farm of burner wallets look the same on a leaderboard.
- **Leverage hides risk.** Liquidations feed each other, while the warning signs sit unread in public position data.
- **Calls can't be trusted.** Signals get edited, deleted or cherry-picked once the outcome is known.

### How Tell stands out

- **It knows the wallet, not just the trade:** skill shrunk for luck, funding trails, same-owner clusters and trading style.
- **Every signal explains itself,** in a plain-English sentence with every scoring reason.
- **Every signal is provable.** It's hashed to Solana before its market resolves and verifiable in your own browser, and its win or loss is graded in public.
- **Powered by 3 Machine Learning Models.** Liquidation cascade risk, market anomaly detection and trader styles, trained on the cleaned data Tell collects across World, Polymarket, Jupiter, Phoenix and Velocity: **11.1M** resolved positions, **714k** perps snapshots and **1.17M** graded trades. Each machine learning model is tested on later data it never saw, and goes live only if it beats the rule it would replace.
- **From intel to action in one click,** on World and Phoenix.
- **Prediction markets and perps together, on Solana.**

### What you can do with Tell

- **Read any market:** Tell's lean with a confidence, a flow map of who is positioned and who moves together, and an alert when the market stops behaving like itself
- **Know any wallet:** its record, edge, skill and trading style, plus its funding trail and linked wallets on Solana
- **Watch the live picture:** where the money is going right now, from top-skill wallets, fresh wallets and the crowd, and every signal as it fires
- **See perps risk:** where traders get liquidated, and a warning when a cascade is building
- **Act in one click:** **Predict on World** and **Trade on Phoenix**, right from the intel

### The numbers we work with today (December 8, 2026)

- **80.8M** trades indexed across World, Polymarket, Jupiter, Phoenix and Velocity, in **668k** markets
- **1.46M** wallets tracked, **513k** of them scored for skill
- **4.16M** perps trades from **40k** wallets
- **397** signals committed to Solana, in **170** Merkle batches

### A market, read

![Tell market page: the Tell read, the flow map and live signals](apps/web/public/press/tell-market.jpg)

- **Tell read** (top): checks the market's trades, wallets, flow and signals, and gives one lean with a confidence.
- **Flow map:** places the most important wallets around each outcome by side, size and skill, and rings the ones that move together.
- **Live signals** (right): each was committed to Solana when it fired.
- **Predict on World:** opens the market on World.

## Architecture

### How it works

![How Tell works: from a trade to a decision](apps/web/public/press/tell-how-it-works.png)

- **Ingestion:**
  - **World** trades are decoded straight from World's `prediCt` program on Solana, live over WebSocket with a sweep every 30 seconds.
  - **Polymarket** trades come from its public trade feed.
  - Perps come from **Jupiter** Perps transactions on Solana, **Phoenix**'s public trade feed, and **Velocity**'s trades and funding.
- **Storage and serving:** trades live in ClickHouse, and every wallet's positions are rebuilt from its fills every 5 minutes. Markets, wallets, clusters and signals live in Postgres. A Hono API serves the React app and a JSON API.
- **Wallets:** on Solana, Tell traces each wallet's funding trail and tells services (exchanges, bridges) apart from people. Only people link wallets into same-owner clusters.

### Signals

| Signal | Fires when |
|---|---|
| Unusual flow | A buy scores 50+ on the unusual-flow score (below) |
| Fresh wallet, large bet | A wallet under 24 hours old makes the market's usual large trade or bigger (at least \$100 on World, \$1,000 on Polymarket) |
| Smart-money move | A proven wallet (top 10% skill, 10+ resolved markets, positive edge) buys at least the market's usual large trade |
| Cluster accumulation | 2+ wallets of one owner buy the same outcome within 6 hours |
| Smart money vs crowd | Skilled wallets' lean sits 15¢+ away from the price (3+ skilled wallets) |
| Perps: skilled open | A top-10% perps trader puts \$100k+ on a side |
| Perps: high leverage | A \$250k+ position at 50x or more |
| Perps: liquidation wave | One side of a market is liquidated at 5x its usual 15-minute level, and \$100k+ |

Every rule was backtested before it went live, replaying each historical buy with only the data available at that moment. On 5- and 15-minute crypto markets, the score added no information: the edge there is speed, not knowledge. So those markets are excluded from informed-flow signals.

### The maths

**Unusual flow** adds up six reasons, each shown to the user:

$$
\text{score} = \text{size} + \text{fresh} + \text{character} + \text{funding} + \text{knowable} + \text{timing},
\qquad
\text{size} = 25\,\log_{10}\!\Big(1 + \frac{\text{usd}}{\text{ref}}\Big)(1 - p)
$$

- **Size** (up to 25): big money on an unlikely outcome. *ref* is the market's 90th-percentile trade over 7 days, and *p* is the price paid.
- **Fresh** (up to 20): a wallet under 24 hours old.
- **Character** (up to 20): 10x the wallet's own median buy.
- **Funding** (up to 25): funded by a top-skill wallet in the last 6 hours.
- **Knowable** (up to 15): how far in advance the category can be known.
- **Timing** (up to 10): within 72 hours of the market's end.

**Skill** rewards being right, not lucky. Over a wallet's resolved positions (stake *s*, outcome *o* = 1 for a win and 0 for a loss, price paid *p*):

$$
\text{edge}_w = \frac{\sum_i s_i\,(o_i - p_i)}{\sum_i s_i}
\qquad\qquad
\text{skill}_w = \frac{n_w}{n_w + k}\,\text{edge}_w
$$

*n* is the wallet's resolved markets, and *k* = 30 for event markets (100 for 5-minute markets). One lucky long shot can't top the board.

**Grading:** a signal only adds information if it beats the price paid. A signal on 9¢ outcomes that win 20% of the time has a +11¢ edge.

$$
\text{signal edge} = \text{win rate} - \overline{\text{price paid}}
$$

### Machine learning models

Each machine learning model is judged only on later data it never saw, using a time split, never a random one. It goes live only if it beats the rule it would replace.

| Machine learning model | Predicts | Held-out result | Baseline | Status |
|---|---|---|---|---|
| Liquidation cascade risk (gradient-boosted trees) | A liquidation wave in the next hour | The riskiest 5% of 15-minute moments held **77%** of waves | Best simple rule: 67% | **Live** on every perp |
| Market anomaly detector (isolation forest) | An hour unlike the market's usual hours | Flagged hours saw a 5¢+ move within 6 hours **43%** of the time | Old rule: 19%. Any hour: 9% | **Live** on every market |
| Trader style clusters | Five trading styles across **298k** wallets | Stable when re-fit on resampled data | n/a | **Live** on every wallet |
| Informed-flow classifier | Whether a trade beats its price | Doesn't beat the market price yet | Market price | Off |
| Tell estimate | A market's true probability, a day out | Doesn't beat the market price (27k resolved markets) | Market price | Off |

Live signals are graded in public too. So far, smart-money moves on Polymarket have won **71%** of 86 graded signals, bought at an average price of 67¢: a **+3.6¢ edge**. The full scoreboard, including signal types that have no edge yet, is on the [Ledger page](https://tellanalytics.xyz/ledger).

The machine learning models are trained in Python (scikit-learn), exported to JSON and run inside the TypeScript API. Parity tests check that they give the same answers as in Python.

### Proof on Solana

Every 60 seconds, the hashes of new signals go into a sorted-pair sha256 Merkle tree. Its root is written to Solana in a Memo transaction: `tell:v1:batch:<id>:root:<hex>:n:<count>`.

```mermaid
sequenceDiagram
  participant E as Tell signal engine
  participant S as Solana
  participant U as You, in the browser
  E->>E: A signal fires and its payload is hashed
  E->>S: Every 60s, a Merkle root in a Memo transaction
  U->>E: Open the signal, with its Merkle proof
  U->>U: Re-hash the payload, walk the proof to the root
  U->>S: Read the Memo transaction
  S-->>U: Same root, committed before the market resolved
```

**Example:** in signal [S-01CA3C436D](https://tellanalytics.xyz/signals/S-01CA3C436D), a top-3% wallet bought Team Yandex at 87¢, five hours before the match resolved. Tell committed it to Solana in [batch 122](https://explorer.solana.com/tx/1jgxMxhzwPUKKnnqntQr33awF2VvcjBjgw6Frf5NPzWFQdFpgvNK9kDGudBqnmLfUagxpXhhmdPprTu96Gsh8Xz?cluster=devnet), 84 seconds after it fired, and graded it a win (+13¢).

The ledger commits to Solana devnet today. Moving to mainnet is a configuration switch, at about one transaction per minute.

### Sharper with time

This is version one. Every market that resolves becomes new training data, so each new version of a machine learning model learns from more history, and it replaces the current one only if it beats it on data neither has seen. The two that are off today switch on the day they beat the market price.

### What's next

- Signal Ledger on Solana mainnet
- A news matcher, to measure exactly who moved before the news broke
- Funding trails and same-owner clusters for Polymarket wallets
- Alerts and API keys for bots and desks

## Run it locally

Requirements: Node 22+, pnpm 10, Docker, Rust (stable), Python 3.11+ with uv.

```bash
cp .env.example .env        # then fill in HELIUS_API_KEY and the other values
pnpm install
pnpm infra:up               # Postgres, ClickHouse, Redis
pnpm dev
```

| Folder | What lives there |
|---|---|
| `apps/web` | The React (Vite) app: Pulse, markets, wallets, perps and the Ledger |
| `apps/api` | The Hono API: JSON for the app and for builders, and the machine learning models at inference time |
| `services/ingest-*` | Ingestion for World, Polymarket and perps (Jupiter, Phoenix, Velocity) |
| `services/intel` | Positions, PnL, skill, smart-money lean, funding trails and same-owner clusters |
| `services/signals` | The signal engine, backtests and the Signal Ledger |
| `ml` | Machine learning model training in Python: cascade risk, anomalies, styles, informed flow, estimate |
| `packages` | Shared schemas, Postgres and ClickHouse migrations, and the World decoder |
| `docs` | How the signal engine, the intelligence layer and World's on-chain format work |

Signal-ledger commits go to **Solana devnet** for now; all market data is mainnet. Never commit `.env` or any keypair file. The full product and build plan is in [PLAN.md](PLAN.md).

## Links

- **Live app:** [tellanalytics.xyz](https://tellanalytics.xyz)
- **Demo video (2:34):** [watch](https://youtu.be/9KmmtMDbjjQ)
- **Signal Ledger and public scoreboard:** [tellanalytics.xyz/ledger](https://tellanalytics.xyz/ledger)
- **Example signal:** [S-01CA3C436D](https://tellanalytics.xyz/signals/S-01CA3C436D) · [its Solana transaction (batch 122)](https://explorer.solana.com/tx/1jgxMxhzwPUKKnnqntQr33awF2VvcjBjgw6Frf5NPzWFQdFpgvNK9kDGudBqnmLfUagxpXhhmdPprTu96Gsh8Xz?cluster=devnet)
- **Every ledger commit on Solana:** [6aNzYAD2…CsC9](https://explorer.solana.com/address/6aNzYAD2oMJaDTfHMx8B4LNmPrteam2o6tL41cE1CsC9?cluster=devnet)
- **How the machine learning models were tested:** [tellanalytics.xyz/#methodology](https://tellanalytics.xyz/#methodology)
- **Deeper docs:** [signal engine](docs/signals.md) · [intelligence layer](docs/intel.md) · [World on-chain notes](docs/world-onchain.md)
- **Sources for the cases above:** [Cointelegraph](https://cointelegraph.com/news/3-polymarket-traders-made-a-timely-bet-on-a-us-iran-ceasefire) (ceasefire) · [The Block](https://www.theblock.co/post/391650/fresh-accounts-netted-1-million-on-polymarket-hours-before-us-airstrikes-on-iran-bubblemaps) (Iran strikes) · [Bubblemaps](https://blog.bubblemaps.io/two-polymarket-clusters-made-350k-betting-on-jensen-huangs-return-to-nvidia/) (Nvidia)
