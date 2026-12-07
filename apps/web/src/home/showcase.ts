// Illustrative content for the landing hero (visual only, never presented as verified):
// - SHOWCASE: ten example signals across perps and prediction markets, rotated in the hero
// - perpLine(): synthetic perp trades mixed into the tape until real perps ingestion exists (PLAN.md §17)
// Real data in the hero: the prediction-market trade lines and the depth numbers.

export interface ShowcaseSignal {
  kind: "perp" | "pm";
  venue: string;          // shown in the tooltip
  line: string;           // the tape line the lens magnifies
  tag: string;            // side/price shown after it
  long: boolean;          // colour: long/YES = blue, short/NO = red
  sentence: string;       // tooltip text
  score: number;
}

export const SHOWCASE: ShowcaseSignal[] = [
  { kind: "perp", venue: "Drift", line: "SOL-PERP", tag: "SHORT 15x · $2.4M", long: false, score: 81,
    sentence: "A top-1% trader opened a $2.4M SOL short at 15x, 40 minutes before the unlock announcement." },
  { kind: "pm", venue: "Polymarket", line: "Will the Fed cut rates in January?", tag: "YES 31¢", long: true, score: 74,
    sentence: "Three linked wallets bought $410k of YES at 31¢ within 20 minutes. None had traded rates before." },
  { kind: "perp", venue: "Jupiter Perps", line: "BTC-PERP", tag: "LONG 8x · $1.1M", long: true, score: 68,
    sentence: "A wallet that front-ran the last two CPI prints added $1.1M of BTC longs, 2h before the release." },
  { kind: "pm", venue: "World", line: "Will Anora win Best Picture?", tag: "YES 9¢", long: true, score: 86,
    sentence: "A 2-hour-old wallet bought $48k of YES at 9¢, funded 6 minutes earlier by a top-5% wallet." },
  { kind: "perp", venue: "Drift", line: "JUP-PERP", tag: "SHORT 20x · $640k", long: false, score: 72,
    sentence: "Funding flipped negative as a wallet cluster stacked $640k of JUP shorts. Smart money: 81% short." },
  { kind: "pm", venue: "Polymarket", line: "Will Real Madrid win the Clásico?", tag: "NO 58¢", long: false, score: 63,
    sentence: "$212k of NO in 15 minutes from wallets with a 71% hit rate on La Liga, before team news broke." },
  { kind: "perp", venue: "Jupiter Perps", line: "WIF-PERP", tag: "LONG 12x · $380k", long: true, score: 66,
    sentence: "A fresh wallet funded from a market maker's hot wallet opened $380k of WIF longs at 12x." },
  { kind: "pm", venue: "World", line: "Will SOL close above $300 on Friday?", tag: "YES 22¢", long: true, score: 70,
    sentence: "Skilled wallets lean 48% YES while the market prices it at 22¢. That's the widest gap this week." },
  { kind: "perp", venue: "Drift", line: "ETH-PERP", tag: "LIQ CLUSTER · $9.8M", long: false, score: 77,
    sentence: "$9.8M of ETH longs sit within 2% of liquidation. The wallets that hunted the last cascade are shorting." },
  { kind: "pm", venue: "Polymarket", line: "Will the ceasefire hold through March?", tag: "NO 27¢", long: false, score: 79,
    sentence: "A wallet that called the last two ceasefire breaks bought $96k of NO at 27¢, 9h before the reports." },
];

const PERPS = [
  ["SOL-PERP", 22], ["BTC-PERP", 18], ["ETH-PERP", 14], ["JUP-PERP", 8], ["WIF-PERP", 8], ["BONK-PERP", 6], ["HYPE-PERP", 8], ["JTO-PERP", 5],
] as const;
const VENUES = ["Drift", "Jupiter Perps"];

/** A synthetic perp trade for the tape: market, side, size, leverage. */
export function perpLine(): { q: string; n: string; long: boolean; venue: string } {
  const total = PERPS.reduce((a, [, w]) => a + w, 0);
  let r = Math.random() * total; let m: string = PERPS[0][0];
  for (const [name, w] of PERPS) { if ((r -= w) <= 0) { m = name; break; } }
  const long = Math.random() < 0.52;
  const usd = Math.exp(4 + Math.random() * 7.5);   // ~$55 to ~$100k, heavy-tailed
  const lev = [2, 3, 5, 5, 8, 10, 10, 15, 20, 25][Math.floor(Math.random() * 10)];
  const size = usd >= 1e4 ? `$${(usd / 1e3).toFixed(1)}k` : `$${Math.round(usd).toLocaleString("en-US")}`;
  const liq = Math.random() < 0.06;
  return { q: m, n: liq ? `LIQUIDATED ${long ? "long" : "short"} ${size}` : `${long ? "LONG" : "SHORT"} ${size} · ${lev}x`, long, venue: VENUES[Math.floor(Math.random() * 2)]! };
}
