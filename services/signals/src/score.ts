// Unusual-flow score and signal sentences (PLAN.md §12.4, §12.5). Pure: unit-tested and shared by live + backtest.
//
// Points (max 100):
//   size      0-25   surprise-weighted size: big relative to this market's usual large trade, on a cheap outcome
//   fresh     0-20   wallet new to the venue (or to Solana, when its funding trail is known)
//   character 0-20   out of character: far bigger than this wallet's own usual buy (needs 5+ prior buys in 30 days),
//                    so established wallets acting on information score too, not only burners
//   funding   0-25   funded shortly before by a skilled wallet/entity (World only, live only; needs funding trails)
//   knowable  0-15   how knowable outcomes in this category are before they're public
//   news      0-15   no matching news yet. DISABLED until the news matcher exists (always 0, shown as such)
//   timing    0-10   close to resolution
// fresh and character are near-exclusive (a fresh wallet has no history). Without news the realistic maximum is ~85,
// so thresholds are set from the backtest, not assumed.

export type Venue = "world" | "polymarket";

export interface TradeFeatures {
  venue: Venue;
  tradeId: string;
  marketId: string;
  category: string;                 // crypto, sports, politics, economics, awards, other
  question: string | null;
  wallet: string;
  direction: "YES" | "NO";
  outcomeLabel: string | null;      // e.g. "Up", "Real Madrid (Yes)", "Yes"
  price: number;                    // paid for the outcome bought, 0..1
  usd: number;
  firedAt: number;                  // unix seconds
  marketP90Usd: number | null;      // 90th-percentile trade size in this market over the prior 7 days
  walletAgeHours: number | null;    // since first seen on this venue (or Solana age when known)
  hoursToEnd: number | null;
  fundingSkillPct?: number | null;  // skill percentile of the wallet/entity that funded this wallet recently
  fundedMinutesBefore?: number | null;
  service?: boolean;                // known maker / service wallet: never a signal
  walletMedianUsd?: number | null;  // median of this wallet's buys over the prior 30 days (as of the trade)
  walletPriorBuys?: number | null;  // how many prior buys that median is based on
  walletSkillPct?: number | null;   // event-market skill percentile (live only: today's score would leak in a backtest)
  walletSkillMarkets?: number | null;
  walletEdge?: number | null;       // average edge per resolved market, in price units
}

export interface Reason { key: string; label: string; points: number; value: string }
export interface Scored { score: number; reasons: Reason[] }

/** Knowability prior by category (refined later by the leakage index, PLAN.md §12.3). */
export const KNOWABILITY: Record<string, number> = {
  awards: 0.9, politics: 0.6, sports: 0.5, economics: 0.4, other: 0.5, crypto: 0.1,
};
/** Floor for the market's "usual large trade", so thin markets don't make every trade look huge. */
export const P90_FLOOR: Record<Venue, number> = { world: 25, polymarket: 200 };

const round = (x: number) => Math.round(x * 10) / 10;

export function scoreTrade(f: TradeFeatures): Scored {
  const reasons: Reason[] = [];
  if (f.service) return { score: 0, reasons: [{ key: "service", label: "Known maker or service wallet", points: 0, value: "excluded" }] };

  const ref = Math.max(f.marketP90Usd ?? 0, P90_FLOOR[f.venue]);
  const mult = f.usd / ref;
  const size = Math.min(25, 25 * Math.log10(1 + mult) * (1 - f.price));
  reasons.push({ key: "size", label: "Size vs this market's usual large trade, on a cheap outcome", points: round(size), value: `${mult.toFixed(1)}x at ${Math.round(f.price * 100)}¢` });

  let fresh = 0;
  if (f.walletAgeHours != null) fresh = f.walletAgeHours < 24 ? 20 : f.walletAgeHours < 24 * 7 ? 10 : 0;
  reasons.push({ key: "fresh", label: "New wallet", points: fresh, value: f.walletAgeHours == null ? "unknown" : ageText(f.walletAgeHours) });

  let character = 0;
  const charMult = f.walletMedianUsd && (f.walletPriorBuys ?? 0) >= 5 ? f.usd / f.walletMedianUsd : null;
  if (charMult != null) character = charMult >= 10 ? 20 : charMult >= 5 ? 14 : charMult >= 3 ? 8 : 0;
  reasons.push({ key: "character", label: "Far bigger than this wallet's usual bet", points: character,
    value: charMult == null ? "not enough history" : `${charMult.toFixed(1)}x its median of ${usdText(f.walletMedianUsd!)} (${f.walletPriorBuys} buys, 30d)` });

  let funding = 0;
  if (f.fundingSkillPct != null && f.fundedMinutesBefore != null && f.fundedMinutesBefore <= 6 * 60) {
    funding = f.fundingSkillPct >= 0.9 ? 25 : f.fundingSkillPct >= 0.75 ? 15 : 5;
  }
  reasons.push({ key: "funding", label: "Funded shortly before by a skilled wallet", points: funding,
    value: f.fundingSkillPct == null ? "no funding trail" : `top ${Math.round((1 - f.fundingSkillPct) * 100)}%, ${Math.round(f.fundedMinutesBefore ?? 0)} min before` });

  const knowable = 15 * (KNOWABILITY[f.category] ?? 0.5);
  reasons.push({ key: "knowable", label: "Outcomes in this category can be known early", points: round(knowable), value: f.category });

  reasons.push({ key: "news", label: "No matching news yet", points: 0, value: "not checked yet (news matcher pending)" });

  let timing = 0;
  if (f.hoursToEnd != null && f.hoursToEnd >= 0 && f.hoursToEnd < 72) timing = 10 * (1 - f.hoursToEnd / 72);
  reasons.push({ key: "timing", label: "Close to resolution", points: round(timing), value: f.hoursToEnd == null ? "unknown" : `${round(f.hoursToEnd)}h before end` });

  const score = Math.max(0, Math.min(100, Math.round(size + fresh + character + funding + knowable + timing)));
  return { score, reasons };
}

export function ageText(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}-minute-old`;
  if (hours < 48) return `${Math.round(hours)}-hour-old`;
  return `${Math.round(hours / 24)}-day-old`;
}

export function usdText(x: number): string {
  return x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 10_000 ? `$${Math.round(x / 1000)}k` : `$${Math.round(x).toLocaleString("en-US")}`;
}

/** The outcome as people read it: Up/Down for World up/down markets, else the label or YES/NO. */
export function outcomeText(f: Pick<TradeFeatures, "direction" | "outcomeLabel" | "question">): string {
  if (f.question && /up or down/i.test(f.question)) return f.direction === "YES" ? "Up" : "Down";
  if (f.outcomeLabel && !/^(yes|no)$/i.test(f.outcomeLabel)) return f.outcomeLabel;
  return f.direction;
}

export type SignalType = "unusual_flow" | "fresh_wallet_large_bet" | "cluster_accumulation" | "smart_money_move" | "smart_crowd_divergence";

/** Plain-English sentence. Every number in it comes from the features (tested). */
export function sentence(type: SignalType, f: TradeFeatures, extra: Record<string, number | string> = {}): string {
  const who = f.walletAgeHours != null && f.walletAgeHours < 24 * 7 ? `A ${ageText(f.walletAgeHours)} wallet` : "A wallet";
  const q = f.question ? `"${f.question.replace(/\s+/g, " ").slice(0, 90)}"` : "this market";
  const what = `${usdText(f.usd)} of ${outcomeText(f)} on ${q} at ${Math.round(f.price * 100)}¢`;
  const ref = Math.max(f.marketP90Usd ?? 0, P90_FLOOR[f.venue]);
  const when = f.hoursToEnd != null && f.hoursToEnd >= 0 && f.hoursToEnd < 72 ? `, ${Math.round(f.hoursToEnd)}h before it resolves` : "";
  switch (type) {
    case "fresh_wallet_large_bet": {
      const v = freshVerdict(f);
      const why = !v ? "" : v.basis === "stake" ? `, an outsized first stake` : `. It fits an insider profile: ${v.markers.slice(0, 3).join(", ")}`;
      return `${who} bought ${what}${when}${why}.`;
    }
    case "smart_money_move":
      return `A top-${Math.max(1, Math.round((1 - (f.walletSkillPct ?? 0)) * 100))}% wallet (${f.walletSkillMarkets} resolved markets, ${Math.round((f.walletEdge ?? 0) * 100)}¢ average edge) bought ${what}${when}.`;
    case "cluster_accumulation":
      return `${extra.wallets} linked wallets bought ${usdText(Number(extra.total_usd))} of ${outcomeText(f)} on ${q} within ${extra.window_hours}h.`;
    default: {
      const mine = f.walletMedianUsd && (f.walletPriorBuys ?? 0) >= 5 && f.usd / f.walletMedianUsd >= 3
        ? ` and ${(f.usd / f.walletMedianUsd).toFixed(0)}x its own usual bet` : "";
      return `${who} bought ${what}. That's ${(f.usd / ref).toFixed(1)}x this market's usual large trade${mine}${when}.`;
    }
  }
}

/**
 * Fresh-wallet large bet (rules from backtest bt-pm-202612062151). A wallet under 24h old on the venue fires when either:
 *  - the stake is huge in absolute terms: Polymarket $100k+ (high confidence; +11.6c edge, n=272 non-sports) or
 *    $50k+ (medium; the $25k-100k band was only +2-3c). World: $5k+ / $2.5k+ (its 99.9th-percentile buy is ~$3.6k;
 *    provisional until the World backtest), or
 *  - the bet is large for the market AND matches the insider profile (2+ markers below). Fresh wallets alone are noise:
 *    across all stakes they were +0.4c, and one-shot fresh long shots lost 8.5c.
 */
export const FRESH_HUGE_USD: Record<Venue, { high: number; medium: number }> = { world: { high: 5000, medium: 2500 }, polymarket: { high: 100_000, medium: 50_000 } };
export const FRESH_MIN_USD: Record<Venue, number> = { world: 100, polymarket: 1000 };
const DECISION_DRIVEN = new Set(["politics", "economics", "awards"]);   // outcomes someone decides or knows in advance

export interface FreshVerdict { confidence: "high" | "medium"; basis: "stake" | "profile"; markers: string[] }

/** Insider-profile markers present on a trade. */
export function insiderMarkers(f: TradeFeatures): string[] {
  const m: string[] = [];
  if (f.fundingSkillPct != null && f.fundedMinutesBefore != null && f.fundedMinutesBefore <= 6 * 60 && f.fundingSkillPct >= 0.75) m.push("funded by a skilled wallet");
  if (DECISION_DRIVEN.has(f.category)) m.push("decision-driven market");
  if (f.hoursToEnd != null && f.hoursToEnd >= 0 && f.hoursToEnd < 72) m.push("close to resolution");
  if (f.usd >= 3 * Math.max(f.marketP90Usd ?? 0, P90_FLOOR[f.venue])) m.push("3x+ the market's usual large trade");
  if (f.price <= 0.35) m.push("cheap outcome");
  return m;
}

export function freshVerdict(f: TradeFeatures): FreshVerdict | null {
  if (f.walletAgeHours == null || f.walletAgeHours >= 24 || f.service) return null;
  const markers = insiderMarkers(f); const huge = FRESH_HUGE_USD[f.venue];
  if (f.usd >= huge.high) return { confidence: "high", basis: "stake", markers };
  if (f.usd >= huge.medium) return { confidence: "medium", basis: "stake", markers };
  const large = f.usd >= FRESH_MIN_USD[f.venue] && f.usd >= Math.max(f.marketP90Usd ?? 0, P90_FLOOR[f.venue]);
  if (large && f.category !== "sports" && markers.length >= 2) return { confidence: markers.length >= 3 ? "high" : "medium", basis: "profile", markers };
  return null;
}

export const isFreshLargeBet = (f: TradeFeatures): boolean => freshVerdict(f) != null;

/** unusual_flow fires at 70+ outside sports (backtest: non-sports 70+ won 50.7% at 42.2c paid, +8.5c, n=574; sports showed no edge at any score). */
export const UNUSUAL_FLOW_MIN = 70;
export const isUnusualFlow = (f: TradeFeatures, score: number): boolean => score >= UNUSUAL_FLOW_MIN && f.category !== "sports";

/**
 * Smart-money move: a proven event-market wallet takes a position that's large for the market. Polymarket now scores
 * ~470k wallets, so its bar is higher (top 5%, 20+ resolved markets, 2c+ edge, $1k+, never sports: the backtest found
 * no edge there); measured on 2026-12-07 it keeps ~12 a day instead of ~900. World keeps its original bar. Not backtested.
 */
const SMART: Record<Venue, { pct: number; markets: number; edge: number; minUsd: number; noSports: boolean }> = {
  world: { pct: 0.9, markets: 10, edge: 0, minUsd: 0, noSports: false },
  polymarket: { pct: 0.95, markets: 20, edge: 0.02, minUsd: 1000, noSports: true },
};
export function isSmartMoneyMove(f: TradeFeatures): boolean {
  const t = SMART[f.venue];
  return f.category !== "crypto" && !(t.noSports && f.category === "sports")
    && (f.walletSkillPct ?? 0) >= t.pct && (f.walletSkillMarkets ?? 0) >= t.markets && (f.walletEdge ?? 0) > t.edge
    && f.usd >= Math.max(f.marketP90Usd ?? 0, P90_FLOOR[f.venue], t.minUsd);
}
