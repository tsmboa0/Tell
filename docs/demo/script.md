# Tell: demo video script (draft 2)

Target length about 2 minutes 45 seconds. Voice-over about 400 words, read calmly at about 145 words a minute.
Screen: the live site, recorded in a real browser at 1288 x 720. Each block lists the voice-over first; *italics*
describe what is on screen. Every number gets re-checked against the live site on recording day.

Sound: a quiet ambient bed under the whole video (see "Music" below), ducked under the voice, rising slightly in the
two pauses marked ⏸.

---

### 1. The problem (0:00 – 0:14)
*Black. A single line of the live trade tape scrolls across. The Tell mark fades in.*

> In every prediction market, someone knows first.
> By the time the price moves, they've already been paid.
> Tell shows you who they are, while it still matters.

### 2. What Tell watches (0:14 – 0:26)
*The homepage hero: the tape moving behind "Every market has a tell." The logos: World, Polymarket, Jupiter, Phoenix, Velocity.*

> Tell reads every trade on World and Polymarket, and every perps fill on Jupiter, Phoenix and Velocity.
> Eighty million trades. One and a half million wallets. Every one of them scored on its track record.

### 3. A market, read in seconds (0:26 – 0:50)
*Type "fed" into the search. Open the Fed decision market. The flow map draws itself.*

> Search any market. Tell reads it for you.
> On the left: who's buying. Top-skill wallets, skilled wallets, brand-new wallets, the crowd.
> On the right: where their money went.
> When the wallets with real track records disagree with the crowd, you see it here first.
*The "Activity" pill, hover card open.*
> And a machine-learning model watches every market for the moments it stops behaving like itself.

### 4. Who is this wallet? (0:50 – 1:05)
*Click a top-skill node: the wallet card. Then the wallet page, with its style pill open.*

> Click any wallet: its record, its edge, the wallets it moves with,
> and the kind of trader it is, learned from three hundred thousand wallets.
*Back on the market, the "Predict on World" button glows.*
> Then act on it, on World, in one click.

### 5. The live picture (1:05 – 1:18)
*Sign in. The hand-off screen, then the dashboard. "Where the money is going right now", then both signal feeds.*

> Signed in, the dashboard is the live picture: where the money is going right now,
> and the signals, prediction markets on one side, perps on the other.

### 6. Perps, before the cascade (1:18 – 1:36)
*SOL-PERP. The liquidation map, then the "Cascade risk" pill with its hover card.*

> On perps, Tell maps exactly where traders get liquidated,
> and a machine-learning model reads that map every fifteen minutes to warn when a liquidation cascade is building, before the first domino falls.

### 7. Receipts (1:36 – 1:52)
*The Ledger: paste a signal id, press Open. The browser recomputes the hash and shows the Solana transaction.*

> A signal you can edit later is worthless.
> Every Tell signal is hashed and written on Solana within a minute, before its market resolves, and graded in public.
> Anyone can verify it, right in the browser. ⏸

### 8. The machine learning (1:52 – 2:30)
*The homepage Models section. Slow scroll across the cards; each card's "Tested" line is legible.*

> Underneath it all is machine learning, trained on Tell's own data:
> eighty million trades, eleven million resolved positions, seven hundred thousand moments across thirty-four perps markets.
> Every model is tested on months it has never seen, with nothing from the future leaking in,
> and it only goes live if it beats our rules.
> Three did.
> The cascade model's riskiest alerts caught three quarters of the liquidation waves, an hour before they hit.
> The anomaly model's flags were followed by a big price move almost five times as often as an ordinary hour.
> And trader styles, learned across three hundred thousand wallets.
> Two models didn't beat the market price yet, so they stay off. We publish that too.
> This is version one. Every market that resolves is new training data, so every retrain makes them sharper. ⏸

### 9. Close (2:30 – 2:45)
*The API section's terminal typing a request, then back to the hero. The URL fades in.*

> Everything you've seen is in the API.
> Tell. Every market has a tell.
> tellanalytics.xyz

---

## Where each claim comes from

| Claim | Source |
|---|---|
| 80M trades, 1.4M wallets | live homepage counters |
| 11M resolved positions; 714k perps moments, 34 markets | ml/uf/results/uf-v1-results.json; ml/cascade/results/cascade-v1-results.json |
| "caught three quarters of liquidation waves, an hour ahead" | cascade: riskiest 5% of moments held 77% of next-hour waves (held-out weeks) |
| "almost five times as often" | anomaly: flagged hours saw a 5c+ move within 6h 43% of the time vs 9% (held-out months) |
| "three hundred thousand wallets" | style: 298,225 wallets |
| "two didn't beat the market price" | uf-v1/v1b and est-v1 results |

## Music

A slow, warm ambient pad: no drums, no melody that competes with the voice, a soft pulse at most, 70–90 BPM, a
little brighter in section 8. Two good routes:
- **Royalty-free library:** Pixabay Music or the YouTube Audio Library (both free for commercial use). Search
  "ambient technology minimal" or "cinematic ambient pad", and avoid anything with vocals or a strong beat.
- **Generated here:** I can synthesise an original pad (layered soft tones, slow swell) with ffmpeg, so there's no
  licence to check.

Mix: music about 20 dB under the voice while speaking, back up a few dB in the two ⏸ pauses and the last five seconds.

## Voice

A calm, low, unhurried voice. ElevenLabs works well ("Adam", "Brian" or similar, stability around 50%), or your
own. Send the audio as one file; the video gets cut to it.
