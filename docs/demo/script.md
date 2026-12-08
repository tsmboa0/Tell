# Tell: demo video script (draft 3)

Hard cap: 3:00 (target 2:50). Voice-over about 445 words (docs/demo/voiceover.txt, ready to paste) at about 160 words a minute.
Pacing: the first card lands at 0:00 with its number already counting; after that, something new on screen every
2–4 seconds (a cut, a card, a hover, a number landing). No still frame longer than 3 seconds.
Screen: the live site, recorded in a real browser at 1288 x 720, plus three headline cards and one "case file" replay
designed for the video. Each block lists the voice-over first; *italics* describe what is on screen. Every number gets
re-checked against the live site and the sources on recording day.

Sound: a quiet ambient bed under the whole video (see "Music" below), ducked under the voice, rising slightly in the
pauses marked ⏸.

Wording rule for the real-world cases: these are patterns flagged by on-chain analysts, not proven insider trading.
Say "bet before the news", "flagged", never "insiders", "caught".

---

### 1. Cold open: someone knows first (0:00 – 0:26)

*No lead-in: card 1 is on screen at frame one, its amount already counting up. Three headline cards in Tell's style,
one after another (hard cuts), each with its outlet and date in small text.*

*Card 1, "April 7, 2026 · Cointelegraph": "Brand-new wallets made $484,575 betting on a US–Iran ceasefire. The first bet came
8½ hours before it was announced."*
*Card 2, "February 28, 2026 · The Block": "Freshly funded accounts netted about $1 million on Polymarket, hours before US
airstrikes on Iran."*
*Card 3, "November 23, 2026 · Bubblemaps": "16 new accounts turned $20,000 into $350,000 before Jensen Huang's return to
Nvidia."*

> April. Brand-new wallets bet on a US–Iran ceasefire, hours before it was announced.
> February. Fresh accounts made a million dollars, hours before the strikes on Iran.
> November. Sixteen new wallets turned twenty thousand dollars into three hundred and fifty thousand, before Jensen Huang's return.
> ⏸ Someone always knows first. By the time the price moves, they've already been paid.

*A brand beat: the Tell mark draws in, with the line beneath it.*

> Tell is intelligence for Solana's prediction markets and perps. It shows you who's moving, while it still matters.

### 2. The replay (0:26 – 0:46)

*The "case file": Tell's own trade history for "Will Jensen Huang rejoin NVIDIA by November 30?". The YES price draws
flat near 3¢ from November 10. Small dots pop in on November 13–17 and the morning of November 23: brand-new wallets
buying YES, sized by their bet. One dot is labelled "$4,101 at 2.7¢ · wallet under a day old". Then the line jumps to
90¢+ at "Nov 23, 13:57 UTC · the news".*

> We replayed one inside Tell.
> In the days before the news, forty-two wallets, each less than a day old, put twenty thousand dollars into YES, at under four cents.
> One bet four thousand dollars, at thirty-seven to one.
> Tell sees every one of them, to the minute.
> And it watches for that pattern, live, on every market.

### 3. A market, read in seconds (0:46 – 1:06)

*Type "president" into the search. Open "Presidential Election Winner 2028" ($277M, on World). The flow map draws itself.*

> Search any market, perp or wallet. Tell reads it for you.
> Who's buying, from top-skill wallets to the crowd, and where their money went.
> When proven wallets disagree with the crowd, you see it first.
> *The "Activity" pill, hover card open.*
> And a machine-learning model watches every market for the moment it stops behaving like itself.

### 4. Who is this wallet? (1:06 – 1:20)

*Click a top-skill node: the wallet card. Then the wallet page, with its style pill open.*

> Click any wallet: its record, its edge, the wallets it moves with, and what kind of trader it is.
> *Back on the market, the "Predict on World" button glows.*
> Then act on it, on World, in one click.

### 5. The live picture (1:20 – 1:30)

*Sign in. The hand-off screen, then the dashboard: "Where the money is going right now", then both signal feeds.*

> The dashboard: where the money is going right now, and live signals for prediction markets and perps.

### 6. Perps, before the cascade (1:30 – 1:52)

*A fourth card, briefly: "October 10, 2025 · $19 billion liquidated in a day · CoinGlass". Then SOL-PERP: the
liquidation map, then the "Cascade risk" pill with its hover card.*

> In October 2025, nineteen billion dollars of leverage was wiped out in a single day.
> Tell maps exactly where traders get liquidated,
> and a machine-learning model reads that map every fifteen minutes to warn when a cascade is building.

### 7. Receipts (1:52 – 2:06)

*The Ledger: paste a signal id, press Open. The browser recomputes the hash and shows the Solana transaction.*

> A signal you can edit later is worthless.
> Every Tell signal is hashed and written on Solana within a minute, before its market resolves, and graded in public.
> Anyone can verify it, right in the browser. ⏸

### 8. The machine learning (2:06 – 2:40)

*The homepage Models section. Slow scroll across the cards; each card's "Tested" line is legible.*

> Underneath it all is machine learning, trained on Tell's own data:
> eighty million trades, eleven million resolved positions, seven hundred thousand moments across thirty-four perps markets.
> Every model is tested on months it has never seen, with nothing from the future leaking in,
> and it only goes live if it beats our rules.
> Three did.
> The cascade model's riskiest alerts caught three quarters of the liquidation waves, an hour before they hit.
> The anomaly model's alerts came before big price moves almost five times as often as normal.
> And trader styles, learned across three hundred thousand wallets.
> Two models didn't beat the market price yet, so they stay off. We publish that too.
> This is version one. Every market that resolves is new training data, so every retrain makes them sharper. ⏸

### 9. Close (2:40 – 2:50)

*The API section's terminal typing a request, then back to the hero. The URL fades in.*

> Everything you've seen is in the API.
> Tell. Every market has a tell.
> tellanalytics.xyz

---

## Where each claim comes from

| Claim | Source |
|---|---|
| Ceasefire: $484,575, brand-new wallets, first bet 8½ hours before | [Cointelegraph](https://cointelegraph.com/news/3-polymarket-traders-made-a-timely-bet-on-a-us-iran-ceasefire), [Euronews](https://www.euronews.com/business/2026/04/09/newly-made-polymarket-accounts-won-massively-on-us-iran-ceasefire-bets) (Lookonchain data) |
| Iran strikes: about $1 million, freshly funded accounts, hours before | [The Block](https://www.theblock.co/post/391650/fresh-accounts-netted-1-million-on-polymarket-hours-before-us-airstrikes-on-iran-bubblemaps), [Forbes](https://www.forbes.com/sites/boazsobrado/2026/03/02/fresh-wallets-made-12m-on-polymarket-hours-before-iran-airstrikes/) (Bubblemaps data) |
| Huang: 16 new accounts, $20,000 into $350,000 | [Bubblemaps](https://blog.bubblemaps.io/two-polymarket-clusters-made-350k-betting-on-jensen-huangs-return-to-nvidia/), [CryptoSlate](https://cryptoslate.com/16-polymarket-wallets-turn-20000-into-350000-before-jensen-huangs-shock-nvidia-return/) |
| The replay: wallets under a day old buying YES at 2–6¢, Nov 13–17; $4,101 at 2.7¢ (37 to 1); news hit the price Nov 23 13:57 UTC | Tell's trade history: market pm:0x6368d1c0…, YES buys at ≤30¢ before the first YES trade at 90¢+, wallets ≤72h old at their first buy |
| October 2025: $19 billion liquidated in a day | [Cointelegraph](https://cointelegraph.com/news/19b-crypto-market-crash-leverage-china-tariffs), [CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained) (CoinGlass data) |
| 80M trades, 1.4M wallets | live homepage counters |
| 11M resolved positions; 714k perps moments, 34 markets | ml/uf/results/uf-v1-results.json; ml/cascade/results/cascade-v1-results.json |
| "caught three quarters of liquidation waves, an hour ahead" | cascade: riskiest 5% of moments held 77% of next-hour waves (held-out weeks) |
| "almost five times as often" | anomaly: flagged hours saw a 5c+ move within 6h 43% of the time vs 9% (held-out months) |
| "three hundred thousand wallets" | style: 298,225 wallets |
| "two didn't beat the market price" | uf-v1/v1b and est-v1 results |

## Music

A slow, warm ambient pad: no drums, no melody that competes with the voice, a soft pulse at most, 70–90 BPM. A
little darker under the cold open, brighter from section 3, brightest under section 9. Two good routes:

- **Royalty-free library:** Pixabay Music or the YouTube Audio Library (both free for commercial use). Search
  "ambient technology minimal" or "cinematic ambient pad", and avoid anything with vocals or a strong beat.
- **Generated here:** I can synthesise an original pad (layered soft tones, slow swell) with ffmpeg, so there's no
  licence to check.

Mix: music about 20 dB under the voice while speaking, back up a few dB in the ⏸ pauses and the last five seconds.
A single low hit on each cold-open card, so the first seconds land.

## Voice

A calm, low, unhurried voice. ElevenLabs works well ("Adam", "Brian" or similar, stability around 50%), or your
own. Send the audio as one file; the video gets cut to it.
