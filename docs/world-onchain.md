# World on Solana: what we found on-chain

Living notes from sampling mainnet. Every fact here was observed on real transactions. World's programs are upgradeable, so re-check before relying on any detail, and add new findings with a date.

Sample data: `fixtures/golden-tx/raw/world-sample-2026-12-06.json` (90 transactions).

## Addresses

| What | Address | Notes |
|---|---|---|
| World program (prediCt) | `prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM` | Appears in every World transaction we've seen, including trades |
| DFlow router | `DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH` | Top-level instruction `SwapWithDestination` on trades |
| JanusFI maker program | `JanusXpm3gsW3c9ErNoUgHppL8dGLvZKB7uekkJEYFP` | Sells outcome tokens from inventory |
| Second maker program | `2DNbzPochEcyCcWMbL4d9S3u9QqQEj5bbe6cSZFvKsbh` | Mints a fresh YES+NO pair per trade (likely BisonFI; unconfirmed) |
| CASH (collateral) | `CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH` | Token-2022, 6 decimals, extensions: permanent delegate, default account state, confidential transfer, **transfer hook**, metadata |
| Outcome-mint metadata authority | `A33ye74iKhkVFrteFbqgH2mdGBcLWm6gzvV5NrJaDcSP` | `updateAuthority` on outcome tokens' metadata; also received collateral in one split trade |
| Fee account (on every trade) | owner `8psNvWTr…` | Takes the largest fee share; probably World's platform fee. Smaller fee shares go to other accounts (likely integrator or route fees). |
| DFlow lander | signer `LanderCP…` | Co-signs routed trades |

## Volume (2026-12-06)

- About **33,000 prediCt transactions a day** (294 in 12.7 minutes).
- Many markets are **short recurring crypto markets**, e.g. "BTC Up/Down" over 15-minute windows. Sports markets exist too (e.g. "Real Madrid (Yes)").

## Transaction format

- Many transactions are **version 1**. RPC calls must send `"maxSupportedTransactionVersion": 1`, or they fail with error `-32015`.
- Use `encoding: "jsonParsed"` and read token balance changes from `meta.preTokenBalances` / `meta.postTokenBalances`. Amounts are integer strings in `uiTokenAmount.amount`.

## Markets and outcome tokens

- Each outcome is a **Token-2022 mint** (6 decimals) with extensions: `mintCloseAuthority`, `permanentDelegate`, `metadataPointer`, `tokenMetadata`.
- **The mint authority, close authority and permanent delegate are the same address,** which we treat as the **market id** (likely the market account/PDA). Both outcomes of a market should share it; verify this in the registry.
- **Market text lives on-chain.** The metadata `name` is the outcome label ("BTC Up", "BTC Down", "Real Madrid (Yes)"), and the `uri` is `https://m.world.xyz/<mint>`, which returns JSON:

  ```json
  {"description":"BTC/USD closes at or above its open between 2026-12-06 09:00:00 UTC and 2026-12-06 09:15:00 UTC.",
   "image":"https://m.world.xyz/img/BTC.png","name":"BTC Up","symbol":"BTC-UP"}
  ```

  So **we don't need World's catalog API** for question text and rules. The catalog endpoint `markets-api-proxy.world-xyz.workers.dev/api/v1/markets` returned **403** to scripts on 2026-12-06.
- **Outcome labels aren't always Yes/No:** we've seen "Up"/"Down" and "(Yes)"/"(No)". The data model stores the mint, the label, and a normalised side (`YES` = Yes/Up, `NO` = No/Down).
- **Mints are closed after markets settle.** A 15-minute market's mint no longer existed hours later, so fetch metadata **as soon as a new mint is seen** and keep it forever.

## Transaction types

| Type | How it looks |
|---|---|
| **Trade (inventory route, JanusFI)** | DFlow `SwapWithDestination` → Janus. The maker transfers outcome tokens to the taker and receives CASH. The taker's CASH is split between the maker and fee accounts. |
| **Trade (mint route, 2DNbzP)** | DFlow `SwapWithDestination` → 2DNbzP → prediCt. The taker and maker both pay CASH; the full collateral (= quantity × $1) goes to a vault; a YES+NO pair is minted; the taker gets their side and the maker's inventory gets the other. |
| **Redemption** | `Burn` of outcome tokens + `TransferChecked` of CASH from a vault (1 CASH per winning token) |
| **Market creation** | prediCt `Initialize` + Token-2022 `InitializeMint2`, `InitializeMintCloseAuthority`, `InitializePermanentDelegate` |
| **Cleanup** | `Burn` of worthless tokens, `CloseAccount` |

### Signers on a trade

Three signers: **the CASH payer**, `LanderCP…` (DFlow), and **the outcome recipient**. The payer and recipient are different addresses on every trade we sampled. We treat them as one user (a high-confidence wallet link) and use the **recipient as the position holder**.

## Pricing: verified examples

All amounts in CASH. Fees are paid by the taker.

**Mint route** (tx `eYm9pL3h…`): the taker bought 3.6718 "BTC Up".
- Taker paid 1.0005, maker paid 2.7539, vault received 3.6718, fees 0.0750 + 0.0075 = 0.0825.
- Taker price ex-fee = (1.0005 − 0.0825) / 3.6718 = **0.2500**; maker price = 2.7539 / 3.6718 = **0.7500**. They sum to $1.00 per pair, as expected.
- Taker effective price incl. fees = 0.2725; fee = 8.2% of what the taker paid.

**Mint route** (tx `3tb6zuXz…`): the taker bought 189.8424 at 0.1190 ex-fee (paid 25.0123, fees 2.4240); the maker paid 167.2541 (0.8810).

**Inventory route** (tx `4e7FMTxp…`): the taker bought 2.2179 from JanusFI.
- Taker paid 1.0005, maker received 0.9336, fees 0.0578 + 0.0058 + 0.0033 = 0.0669.
- Price ex-fee = 0.9336 / 2.2179 = **0.4209**; effective = 0.4511; fee 6.7%.

**Inventory sell** (tx `5NkGMSDf…`): the seller sent 10.9287 to the mint-maker's inventory. The maker's CASH wallet paid 5.8033; **the proceeds (5.5039) went to a destination wallet that is not a signer** (DFlow "swap with destination"); fees 0.2994. Price ex-fee 0.531, effective 0.5036.

**Merge sell** (tx `49d5s5dh…`): the seller's tokens and the maker's opposite tokens were both burned, and the vault paid out 5.0167 (1 CASH per pair). The seller got 4.8280, the maker got 0.1705, fees 0.0181. Seller price ex-fee 0.966.

**Hybrid buy** (tx `2wLt6th2…`, third maker `Tri3NG4H…`): of 16.3037 tokens, 3.6091 came from inventory and 12.6946 were freshly minted (the vault received 12.6946). Price ex-fee 0.990: a near-certain outcome.

**Paid in another token** (tx `3evkLcrv…`, `4S8idq41…`): the user paid in SOL, or in a memecoin routed through Raydium to SOL. DFlow swapped it to CASH through an Orca Whirlpool, so the CASH came from the pool (owner `4FXYufEq…`), not the user.

### More trade patterns found in larger samples (2026-12-06)

All of these are handled and tested (`packages/world-decoder/test/decode.test.ts`, fixtures `world-stablecoin-payments-*`, `world-sell-edge-cases-*`, `world-multi-maker-*`):

- **Paid in USDC or USDT.** A stablecoin pool swaps to CASH inside the trade. The pool's **CASH outflow and its stablecoin inflow sit in different accounts**, so the user's CASH source is picked among non-signer, non-maker CASH outflows by matching the stablecoin inflow amount.
- **Several makers fill one order.** The minted pair's opposite outcome, and the inventory, are **split across two or three maker wallets** (e.g. mint-maker plus tri-maker). Parts are summed per outcome; the vault still receives exactly the minted total.
- **Sells paid straight to the seller.** The seller signer receives CASH while also giving up outcome tokens, so signers are checked first, before non-signer destinations.
- **Redemptions routed through DFlow.** A winning token is sold back with no maker; the vault pays 1 CASH per token. These are recorded as redemption events, not trades.
- **Dust trades** (median $0.02) carry fees above 12% of notional, presumably because of a minimum fee. They're real, but excluded from fee statistics.

### Data-quality invariants (checked after every decoder change)

| Check | Expected | 2026-12-06 |
|---|---|---|
| Fills with price ≤ 0 or ≥ 1 | 0 | 0 |
| Fills with route `unknown` | 0 | 0 |
| Fee share by route | ~1.5–5% | 1.5–4.6% |
| User price + makers' price on mint trades | 1.00 per pair | verified in tests |
| Taker ROI on resolved fast markets | slightly negative (fees + maker spread) | −8.6% |

The `redecode` mode of `services/ingest-world` re-fetches and re-decodes stored trades that fail these checks after a decoder fix.

### Makers

| Maker | Program | CASH wallet | Styles seen |
|---|---|---|---|
| JanusFI | `JanusXpm3…` | `4H6mGpUj…` (also holds inventory) | inventory |
| Mint-maker (likely BisonFI) | `2DNbzPoc…` | `7ZqA8dqj…` (inventory under other owners, e.g. `Hbcj8zR4…`) | mint, inventory, merge |
| Tri-maker | `Tri3NG4H…` | `Ae52671Q…` | hybrid (inventory + mint) |

### Decoding rule (implemented in `packages/world-decoder`)

1. **Taker leg:** a signer receiving (buy) or sending (sell) outcome tokens.
2. **Mint or merge part:** a non-taker receives (buy) or gives up (sell) the *opposite* outcome, and a CASH-only, non-signer **vault** receives (or pays) exactly that amount.
3. **Inventory part:** a non-taker gives (buy) or takes (sell) the *same* outcome.
4. **Route:** both parts make a hybrid; only the vault part is a mint (buy) or merge (sell); only the counter-move is inventory.
5. **Maker CASH wallets:** known maker wallets, the inventory owner, and (on buys) other non-signer CASH outflows.
6. **User CASH:**
   - buy: a signer's outflow, or an AMM pool's outflow when paying with another token
   - sell: the largest CASH-only gain that isn't the vault, a maker or a known fee wallet (the proceeds destination)
7. **Fees:** every remaining CASH-only gain.
8. **Prices:**
   - buy: `price = (paid − fees) / qty`
   - sell: `price = (received + fees) / qty`
   - `effective = user CASH / qty`

The payer/recipient pair is recorded as a wallet link (`co_signer` on buys, `proceeds_destination` on sells).

**Decoder result on the 90-transaction sample:** 30 trades (20 mint, 7 inventory, 2 merge, 1 hybrid), 8 redemptions, 16 burns, 8 market creations, 28 cleanups; zero unclassified, zero warnings. Seven trades are hand-checked in `packages/world-decoder/test/decode.test.ts`.

**Known limits:**
- The known maker and fee wallet lists are seeded from this sample. Learning them automatically comes next.
- Payments in native SOL have no token balance record, so `paidWith.amount` is "unknown" for those.

## Operator instructions (decoded 2026-12-06)

World's operator key **`DDucv2De…`** signs instructions with no token movement. Decoded in `packages/world-decoder/src/world-ix.ts`:

| Instruction | Discriminator | Accounts | Data |
|---|---|---|---|
| **determine_outcome** | `1871166631956d52` | operator, **market**, config `3szuQm…`, program | `u16` outcome in bps: `10000` = YES/Up wins, `0` = NO/Down wins |
| **post prices** | `aab62bef614ee1ba` | operator, **market**, config, program | 96 bytes: `[0..2)` header, `[2..34)` **32-byte feed id** (starts `0x0002`, which looks like a Chainlink Data Streams id), `[34..42)` window start (unix ms), `[42..50)` window end (unix ms), `[50]` `Option<u64>` open price, `[59]` `Option<u64>` close price |
| close market | `589af8ba300e7bf4` | 11 accounts | none; followed by token `CloseAccount`s (vaults, mints) |

- **Each up/down window gets two price posts:** the open at the window start, and the close at the window end, which is also the next window's open.
- **The posted prices drive the outcome.** In every sampled case, close ≥ open gave `10000` (Up) and close < open gave `0`. This is a test in `decode.test.ts`.
- **The raw price scale differs per feed.** BTC-like feeds read naturally at 8 decimals (e.g. 58,909.18); other feeds need a scale, to be calibrated against Pyth per feed id.
- **Two different feed ids priced BTC-like values about 2% apart in the same window** (≈58.9k and ≈60.2k). The asset per feed id is mapped by joining the market account to its outcome mints' rule text. To investigate.
- **Up/down windows seen:** 5 minutes, 15 minutes and **1 hour**.

**Feed id → asset** (learned by majority vote from markets where both the account and the rule text are known; `services/ingest-world/src/reconcile.ts`):

| Feed id (prefix) | Asset | Raw value seen (÷1e8) |
|---|---|---|
| `0002ee6757…` | BTC | ≈ 43,939,745 |
| `0002fbf9f5…` | ETH | ≈ 1,392,255 |
| `00028f8091…` | SOL | ≈ 58,858 |
| `0002187b42…` | HYPE | ≈ 60,258 |
| `0002d8a051…` | XRP | ≈ 742 |

The raw values aren't 8-decimal USD for most feeds, so **the scale per feed must be calibrated against Pyth** before comparing prices. Outcomes only need open vs close from the same feed, so they don't depend on the scale.

This makes Settlement Watch strong for up/down markets. For each market it checks:
1. that the outcome matches the posted open/close
2. that the posted open/close match an independent source (Pyth at the same timestamps)
3. how long resolution took after the window ended

## Market ids (decided 2026-12-06)

Outcome mints are closed within minutes of a short market settling, so a backfill often meets mints that no longer exist. Ids are therefore assigned by a fixed rule, so they don't depend on processing order:

- **Up/down crypto markets:** `updown:<ASSET>:<start ISO>:<end ISO>`, parsed from the rule text, which both outcomes share. The on-chain authority is stored in `markets.onchain_id` when known.
- **Everything else:** the on-chain mint authority. It's read from the live mint, or **learned from the transaction itself**: `mintTo` and `initializeMint` instructions name the authority even after the mint is gone. Mint-route trades, hybrid trades and market creations always reveal it.

## Long-running markets and on-demand discovery

- **Sports and event markets are created weeks ahead.** Examples sampled were created on Oct 27–30, 2026 and resolved on Dec 6.
- **Their market accounts no longer exist after resolution.** An undecoded operator transaction (no token movement) appears about 1.5h before `determine_outcome`, probably closing trading.
- **A market account's first transaction is its creation,** and `initializeMint2` names both outcome mints with the market account as mint authority.
- **So when a resolution or price post names an unknown market,** the ingester fetches that one creation transaction and resolves the mints through their metadata URIs (`discoverUnknownMarkets`, about 3–5 credits per market). This replaces the need for a full-history backfill just to know what each market was.

## What a backfill showed (2 hours ending 2026-12-06 09:36 UTC)

- **About 4,100 World transactions, 1,173 trades, about $32,000 volume:** roughly **$380k a day**.
- **Markets:** about 90 new markets an hour. Most are recurring **5-minute and 15-minute up/down markets on BTC, ETH, SOL, XRP and HYPE**; BTC dominates volume. Sports markets also trade (football, NFL, F1), e.g. "Will Arsenal win?", "Kimi Antonelli wins Abu Dhabi Grand Prix 2026".
- **Sports rule text** follows the template `Resolves YES if the answer to "<question>" is yes; otherwise NO.`, or `Resolves YES if <statement>; otherwise NO.`
- **Fees are high:** an average of **5–7% of notional** on most routes (about 2% on some inventory sells).
- **Trade size:** median about $3, p90 about $45, p99 about $260, largest seen about $3,500. A $1,000+ entry is genuinely unusual here.
- **Routes:** the mint-maker dominates (mint route about 50% of trades). Hybrids are few but large (about $7.8k in 31 trades).

## Credit costs observed

- **Investigation runs:** about 200 credits.
- **Backfill:** about 2,400 credits per hour of chain history. That's one `getTransaction` per transaction, plus about one `getAccountInfo` per new mint.
- **Live:** about 58k credits a day, roughly **1.7M a month**: 17% of the Helius Developer plan's 10M.
