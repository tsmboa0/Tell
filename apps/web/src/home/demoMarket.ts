// Illustrative data for the homepage demo: a plausible market built in code, never fetched. A seeded generator keeps it
// identical on every visit; times are relative to now so it never looks stale. The demo frame labels it as illustrative.
import type { Bubble, IntelSignal, LinePoint, MarketIntel, ModelRow, Moment, Outcome, Read, TapeRow } from "../intel/types";

let seed = 20261207;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hex = (n: number) => Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(rnd() * 16)]).join("");
const wallet = () => `0x${hex(40)}`;
const NOW = Date.now(), H = 3600_000, D = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// the event's picture: a dark medallion with a columned building, as an inline SVG (no network)
export const DEMO_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<defs><radialGradient id="g" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#1f3b57"/><stop offset="1" stop-color="#0b1621"/></radialGradient>
<linearGradient id="s" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#e8eef5"/><stop offset="1" stop-color="#9fb3c8"/></linearGradient></defs>
<rect width="120" height="120" fill="url(#g)"/>
<g fill="url(#s)"><path d="M60 26 L94 44 H26 Z"/><rect x="28" y="46" width="64" height="5" rx="1"/>
<rect x="33" y="54" width="6" height="30" rx="1"/><rect x="45" y="54" width="6" height="30" rx="1"/><rect x="57" y="54" width="6" height="30" rx="1"/><rect x="69" y="54" width="6" height="30" rx="1"/><rect x="81" y="54" width="6" height="30" rx="1"/>
<rect x="26" y="86" width="68" height="5" rx="1"/><rect x="22" y="93" width="76" height="5" rx="1"/></g></svg>`)}`;

const read = (score: number, dir: "YES" | "NO" | null, confidence: Read["confidence"], parts: Array<[number, number, string]>, sentence: string): Read => ({
  score, dir, confidence, sentence,
  components: (["signals", "skilled", "outsized", "fresh"] as const).map((key, i) => ({
    key, label: ["Signals", "Skilled money", "Outsized flow", "New wallets"][i]!, dir: parts[i]![0], strength: parts[i]![1], evidence: parts[i]![2],
  })),
});

const OUTCOMES: Outcome[] = [
  { id: "demo:cut25", name: "25 bps cut", price: 0.34, change_24h: 0.06, volume: 18_240_000, volume_24h: 1_480_000, trades: 61_200, wallets: 2_140, p90: 4_100,
    n_skilled: 512, skilled_usd: 4_120_000, signals: 6, trade_signals: 4, skilled_share: 0.71, crowd_share: 0.29,
    read: read(78, "YES", "high", [[1, 22, "4 informed-flow signals in 14 days, all on YES"], [1, 21, "512 skilled wallets hold 71% of their money on YES vs 29% for everyone else"],
      [1, 18, "$2.4M in outsized trades, 81% YES"], [1, 17, "$640k from new wallets, 88% YES"]], "Skilled and brand-new money is buying a cut the market still prices at 34¢.") },
  { id: "demo:hold", name: "No change", price: 0.62, change_24h: -0.05, volume: 16_900_000, volume_24h: 1_120_000, trades: 54_800, wallets: 2_480, p90: 3_600,
    n_skilled: 461, skilled_usd: 3_380_000, signals: 2, trade_signals: 1, skilled_share: 0.33, crowd_share: 0.68,
    read: read(41, "NO", "medium", [[-1, 8, "1 signal in 14 days, on NO"], [-1, 18, "461 skilled wallets hold 33% of their money on YES vs 68% for everyone else"],
      [-1, 11, "$1.3M in outsized trades, 64% NO"], [0, 4, "$90k from new wallets, split"]], "Skilled money is leaving the favourite.") },
  { id: "demo:cut50", name: "50+ bps cut", price: 0.03, change_24h: 0.01, volume: 4_310_000, volume_24h: 210_000, trades: 12_900, wallets: 940, p90: 1_200,
    n_skilled: 118, skilled_usd: 610_000, signals: 0, trade_signals: 0, skilled_share: 0.06, crowd_share: 0.05,
    read: read(9, null, "low", [[0, 0, "no trade signals in 14 days"], [1, 4, "118 skilled wallets hold 6% of their money on YES vs 5% for everyone else"],
      [0, 3, "$80k in outsized trades, split"], [0, 2, "little new-wallet money"]], "Nothing stands out.") },
  { id: "demo:hike", name: "25 bps hike", price: 0.01, change_24h: 0, volume: 2_350_000, volume_24h: 60_000, trades: 6_700, wallets: 610, p90: 800,
    n_skilled: 73, skilled_usd: 240_000, signals: 0, trade_signals: 0, skilled_share: 0.02, crowd_share: 0.02,
    read: read(5, "NO", "low", [[0, 0, "no trade signals in 14 days"], [-1, 3, "73 skilled wallets hold 2% of their money on YES"],
      [0, 2, "$40k in outsized trades"], [0, 0, "no new-wallet money"]], "Nothing stands out.") },
].map((o) => ({ ...o, image: DEMO_IMAGE, question: `Will the Fed announce a ${o.name.toLowerCase()} in March?`, status: "open", resolved_outcome: null, last_trade: iso(NOW - 4 * 60_000),
  world: ["demo:cut25", "demo:hold"].includes(o.id) ? { status: "found" as const, id: o.id, question: `Fed decision — March: ${o.name}`, url: "https://world.xyz", exact: true } : { status: "none" as const, id: null, question: null, url: null, exact: false } }));

// ---- wallets around the pick: 64 positions, a few skilled whales on YES, three linked groups, some brand-new wallets
const NODES: Bubble[] = Array.from({ length: 64 }, (_, i) => {
  const yes = i < 6 || rnd() < 0.66; const skill = i < 22 ? (rnd() < 0.7 ? 0.9 + rnd() * 0.095 : 0.7 + rnd() * 0.2) : rnd() < 0.25 ? 0.75 + rnd() * 0.2 : rnd() * 0.7;
  const value = Math.round(520_000 * Math.pow(0.915, i) * (0.75 + rnd() * 0.5)); const entry = yes ? 0.14 + rnd() * 0.16 : 0.58 + rnd() * 0.12;
  const fresh = [4, 11, 17, 29, 38].includes(i); const first = NOW - (fresh ? 0.4 + rnd() * 0.5 : 4 + rnd() * 40) * D;
  return {
    wallet: wallet(), side: yes ? "YES" : "NO", shares: value / 0.34, value, bought: value * (0.8 + rnd() * 0.4), sold: value * rnd() * 0.2, pnl: yes ? value * (0.34 - entry) / 0.34 : -value * 0.08,
    entry, first: iso(first), last: iso(NOW - rnd() * 3 * D), trades: 2 + Math.floor(rnd() * 28), skill_pct: fresh ? null : clamp(skill, 0, 0.995), skill_markets: fresh ? null : 12 + Math.floor(rnd() * 160),
    edge: fresh ? null : 0.01 + rnd() * 0.07, age_days: fresh ? 0.6 : 40 + rnd() * 700, fresh, early: i < 10, signal: [0, 4, 7, 11, 19].includes(i),
    importance: clamp(1 - i / 72 + (skill > 0.9 ? 0.06 : 0), 0.05, 1), group: [1, 9, 23].includes(i) ? 0 : [3, 14, 31, 40].includes(i) ? 1 : [6, 27].includes(i) ? 2 : null,
  };
});
const LINKS = [[1, 9, "funded by the same wallet"], [9, 23, "funded by the same wallet"], [3, 14, "entered within 10 min"], [14, 31, "entered within 10 min"], [31, 40, "entered within 10 min"], [6, 27, "funded by the same wallet"]]
  .map(([a, b, reason]) => ({ source: NODES[a as number]!.wallet, target: NODES[b as number]!.wallet, reason: reason as string }));

// ---- 45 days: the price drifts up from 12¢ while skilled money moves first
const DAYS = 45;
const priceAt = (t: number) => 0.12 + 0.22 * Math.pow(t, 1.6) + 0.012 * Math.sin(t * 19);   // t in [0,1]
const LINES: LinePoint[] = Array.from({ length: DAYS }, (_, i) => {
  const t = i / (DAYS - 1);
  return { d: iso(NOW - (DAYS - 1 - i) * D).slice(0, 10), price: priceAt(t), skilled: clamp(0.36 + 0.36 * Math.pow(t, 0.8) + 0.03 * Math.sin(i * 1.7), 0, 1), crowd: clamp(0.22 + 0.07 * t + 0.025 * Math.sin(i * 1.3 + 1), 0, 1) };
});
const PRICE = Array.from({ length: DAYS * 6 }, (_, i) => {
  const t = i / (DAYS * 6 - 1);
  return { t: iso(NOW - (1 - t) * (DAYS - 1) * D), p: clamp(priceAt(t) + (rnd() - 0.5) * 0.014, 0.05, 0.6) };
});
const MOMENTS: Moment[] = [
  { t: iso(NOW - 31 * D), kind: "skilled", side: "YES", label: "Top-2% wallet bought $212k YES at 14¢" },
  { t: iso(NOW - 19 * D), kind: "signal", label: "Unusual flow: $96k YES, 38x the usual trade" },
  { t: iso(NOW - 12 * D), kind: "move", label: "+9¢ in a day" },
  { t: iso(NOW - 6 * D), kind: "skilled", side: "YES", label: "Three linked wallets bought $340k YES within 10 min" },
  { t: iso(NOW - 2 * D), kind: "signal", label: "A new wallet staked $120k on YES" },
];

const SIGNALS: IntelSignal[] = ([
  ["fresh_wallet_large_bet", 2 * D, 0, 86, "A wallet created 9 hours earlier staked $120k on YES at 31¢, its first and only trade."],
  ["cluster_accumulation", 6 * D, 3, 81, "Three wallets funded by the same address bought $340k of YES within 10 minutes."],
  ["unusual_flow", 9 * D, 7, 74, "$84k of YES at 26¢: 31x this market's usual large trade, from a top-4% wallet."],
  ["smart_crowd_divergence", 13 * D, null, 69, "Skilled wallets now hold 64% of their money on YES; everyone else holds 27%."],
  ["unusual_flow", 19 * D, 19, 72, "$96k of YES at 19¢: 38x the usual large trade, 25 days before the decision."],
  ["smart_money_move", 31 * D, 0, 66, "A top-2% wallet with 140 resolved markets bought $212k of YES at 14¢."],
] as const).map(([type, ago, who, score, sentence], i) => ({
  id: `demo-${i}`, type, fired_at: iso(NOW - ago), market_id: "demo:cut25", outcome: "25 bps cut", wallet: who == null ? null : NODES[who]!.wallet, score, direction: "YES",
  price_at_fire: priceAt(1 - ago / (DAYS * D)), sentence, batch_id: 4100 + i, grade: null,
}));

const MODELS: ModelRow[] = [
  { code: "uf_rules", name: "Unusual-flow rules", version: "v1", status: "live", result: "4", result_label: "hits on this event", validation: { kind: "backtest", label: "edge per $1 at fire price", value: 0.085, display: "+8.5¢", detail: "50.7% win vs 42.2¢ paid · n=574 · ROI +9.2%" } },
  { code: "fresh", name: "Fresh-wallet profile", version: "v1", status: "live", result: "2", result_label: "wallets flagged", validation: { kind: "backtest", label: "edge on $100k+ first stakes", value: 0.116, display: "+11.6¢", detail: "n=272 non-sports · ROI +13%" } },
  { code: "skill", name: "Skilled-wallet scoring", version: "v1", status: "live", result: "512", result_label: "skilled positions here", validation: { kind: "coverage", label: "wallets with a scored record", value: null, display: "478,960", detail: "5+ resolved markets each, shrunk toward zero for luck" } },
  { code: "lean", name: "Smart money vs crowd", version: "v1", status: "live", result: "+42 pts", result_label: "more YES than the crowd", validation: { kind: "none", label: "not backtested yet", value: null, display: "–", detail: "fires at most once a week per market" } },
  { code: "link", name: "Wallet-link model", version: "v0", status: "training", result: "3", result_label: "linked groups among top holders", validation: { kind: "none", label: "rules live, model training", value: null, display: "–", detail: "funding families + same-side entries within 10 min" } },
  { code: "uf_ml", name: "Informed-flow classifier", version: "v0", status: "training", result: "–", result_label: "not used in the read yet", validation: { kind: "none", label: "v0 doesn't beat the price yet", value: null, display: "1.04M", detail: "graded trades · out-of-sample log loss 0.612 vs price 0.607" } },
];

const TAPE: TapeRow[] = Array.from({ length: 10 }, (_, i) => {
  const n = NODES[(i * 5) % 30]!;
  return { market_id: "demo:cut25", outcome: "25 bps cut", wallet: n.wallet, side: "BUY", outcome_side: n.side, price: n.side === "YES" ? 0.3 + rnd() * 0.04 : 0.62, usd: Math.round(18_000 + rnd() * 110_000), t: iso(NOW - (i * 7 + rnd() * 6) * H), skill_pct: n.skill_pct };
});

export const DEMO_MARKET: MarketIntel = {
  event: { id: "demo-fed-march", title: "Fed decision in March?", image: DEMO_IMAGE, venue: "polymarket", category: "economics", ends_at: iso(NOW + 23 * D), status: "open", multi: true,
    volume: 41_800_000, volume_24h: 2_870_000, trades: 135_600 },
  outcomes: OUTCOMES, headline: "demo:cut25", focus: "demo:cut25",
  tiles: { signals_14d: 6, outsized_7d: 2_400_000, fresh_7d: 640_000, skilled_wallets: 1_164 },
  signed_in: true, locked: false,
  bubbles: { caption: "The 10 most important wallets hold 46% of the money here; 8 of them are on YES, and 3 linked groups stand out.", nodes: NODES, links: LINKS, funders: [] },
  lines: LINES, price: PRICE, moments: MOMENTS,
  concentration: [{ side: "YES", top10: 3_140_000, total: 6_820_000, holders: 1_420 }, { side: "NO", top10: 1_210_000, total: 4_930_000, holders: 980 }],
  models: MODELS, signals: SIGNALS, skilled: NODES.filter((n) => (n.skill_pct ?? 0) >= 0.75).slice(0, 12), tape: TAPE,
  resolution: { status: "open", ends_at: iso(NOW + 23 * D), winner: null, graded: 0, right: 0, pending: 6 },
  rules: "Resolves to the change in the upper bound of the target federal funds range announced at the FOMC's March meeting.",
};
