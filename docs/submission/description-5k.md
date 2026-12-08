## Tell: intelligence for prediction markets and perps on Solana

In poker, a *tell* is a small behaviour that gives away what a player holds. Markets have tells too:

- **Apr 2026:** brand-new wallets made **$484k** betting on a US–Iran ceasefire, starting 8½ hours before it was announced
- **Feb 2026:** fresh accounts netted about **$1M** on Polymarket, hours before US strikes on Iran
- **Nov 2026:** 16 new wallets turned 20k into **$350k** before Jensen Huang's return to Nvidia

All three happened on-chain, in public, before the news. All three were spotted only after.

**Tell reads these tells as they land.** It reads every trade on **World** and **Polymarket** and every perps fill on **Jupiter**, **Phoenix** and **Velocity**, works out who is behind it, and how informed they are. Then it turns the flow into signals you can act on, each one hashed to Solana before its market resolves and graded in public.

Underneath: **80.8M** trades indexed, **1.46M** wallets watched and **3 machine learning models** trained on Tell's own data.

## Deep Dive

![Tell's homepage](https://tellanalytics.xyz/press/tell-homepage.jpg)

### The problem

- **Informed money moves before the news,** and it's spotted only after.
- **Wallets are anonymous:** a proven trader and a lucky gambler look the same.
- **Leverage hides risk:** liquidations cascade with little warning.
- **Calls can't be trusted:** signals get edited or cherry-picked after the fact.

### How Tell stands out

- **It knows the wallet, not just the trade:** skill shrunk for luck, funding trails, same-owner clusters and trading style.
- **Every signal explains itself** in plain English, with every scoring reason.
- **Every signal is provable:** hashed to Solana before its market resolves, verifiable in your browser, graded in public.
- **Powered by 3 Machine Learning Models,** trained on cleaned data from all five venues (**11.1M** resolved positions, **714k** perps snapshots). Each went live only after beating the rules on data it never saw.
- **From intel to action in one click,** on World and Phoenix.

### What you can do with Tell

- **Read any market:** Tell's lean, a flow map of who is positioned and who moves together, and anomaly alerts
- **Know any wallet:** its record, edge, skill, style, funding trail and linked wallets
- **Watch the live picture:** where the money is going right now, and every signal as it fires
- **See perps risk:** where traders get liquidated, and when a cascade is building
- **Act in one click:** **Predict on World** and **Trade on Phoenix**

![Tell market page](https://tellanalytics.xyz/press/tell-market.jpg)

*A market page: the Tell read gives one lean with a confidence, the flow map shows who is positioned and who moves together, live signals sit on the right, and Predict on World opens the market on World.*

### How it works

![How Tell works: from a trade to a decision](https://tellanalytics.xyz/press/tell-how-it-works.png)

![The maths: edge, skill and signal edge](https://tellanalytics.xyz/press/tell-maths.png)

### Machine learning results, on data never seen in training

| Machine learning model | Result | Baseline |
|---|---|---|
| Liquidation cascade risk | Riskiest 5% of moments held **77%** of next-hour liquidation waves | 67% |
| Market anomaly detector | Flagged hours saw a 5¢+ move **43%** of the time | 9% (any hour) |
| Trader style clusters | 5 styles across **298k** wallets, stable when re-fit | n/a |

Two more don't beat the market price yet, so they stay off.

### The numbers we work with today (December 8, 2026)

**80.8M** trades indexed· **668k** markets · **1.46M** wallets tracked (**513k** scored for skill) · **4.16M** perps trades · **397** signals in **170** Solana batches

### Proof on Solana

Every 60 seconds, new signal hashes go into a Merkle tree, and its root is written to Solana in a Memo transaction (devnet today). Example: in [S-01CA3C436D](https://tellanalytics.xyz/signals/S-01CA3C436D), a top-3% wallet bought at 87¢, five hours before the match. Tell committed it 84 seconds after it fired ([transaction](https://explorer.solana.com/tx/1jgxMxhzwPUKKnnqntQr33awF2VvcjBjgw6Frf5NPzWFQdFpgvNK9kDGudBqnmLfUagxpXhhmdPprTu96Gsh8Xz?cluster=devnet)), then graded it a win.

### Sharper with time

This is version one. Every market that resolves becomes new training data, so each new version of a machine learning model learns from more history, and it replaces the current one only if it beats it on data neither has seen. The two that are off today switch on the day they beat the market price.

### Links

[Live app](https://tellanalytics.xyz) · [Demo video](https://youtu.be/9KmmtMDbjjQ) · [Code](https://github.com/tsmboa0/Tell) · [Signal Ledger](https://tellanalytics.xyz/ledger) · [Methodology](https://tellanalytics.xyz/#methodology)
