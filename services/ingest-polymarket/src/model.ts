// Pure mapping from Polymarket API objects to Tell rows. Unit-tested.
import { createHash } from "node:crypto";
import { parseList, type GammaEvent, type GammaMarket, type PolyTrade } from "./api.js";

export const marketId = (conditionId: string) => `pm:${conditionId}`;

export interface MarketRow {
  id: string; venue: "polymarket"; question: string; rules: string | null; category: string | null; ends_at: string | null;
  status: "open" | "closed" | "resolved"; resolved_outcome: string | null; yes_token: string | null; no_token: string | null;
  series: string | null; onchain_id: string; volume: number;
  image: string | null; event_image: string | null; event_title: string | null; outcome_label: string | null;
}

/** Category from the event's tags (markets carry none). First matching known label wins. */
const CATEGORY_MAP: Array<[RegExp, string]> = [
  [/politic|election|government|geopolitic|world|trump/i, "politics"],
  [/sport|nfl|nba|mlb|nhl|soccer|football|tennis|ufc|f1|golf|esports/i, "sports"],
  [/crypto|bitcoin|ethereum|solana/i, "crypto"],
  [/econom|fed|inflation|finance|stocks|business|tech|ai/i, "economics"],
  [/award|oscar|grammy|culture|entertainment|movie|music|celebrit/i, "awards"],
];
/** Question-text fallback for markets whose event carries no useful tag (common for live-discovered sports markets). */
export const SPORTS_QUESTION = /\b(vs\.?|v\.)\s|\bO\/U\s?\d|\bspread:|\bmap \d+ winner|\bgame \d+ winner|\b(counter-strike|dota|valorant|league of legends|lol:|overwatch|rocket league)\b|\bgrand prix\b|\bend in a draw\b|\bwin on \d{4}-\d{2}-\d{2}\b|\bexact score\b|\b(fc|afc|cf|sc|bk|united|city)\b.*\bwin\b/i;
export const POLITICS_QUESTION = /\b(election|elected|president(ial)?|prime minister|parliament|senate|congress|votes?|trump|putin|zelensky|xi jinping|ceasefire|nominee|governor|mayor)\b/i;
export const ECON_QUESTION = /\b(home value|rental price|cpi|inflation|gdp|interest rates?|fed\b|unemployment|jobs report|recession|ipo|market cap|stock|earnings|h100)\b/i;
const CRYPTO_ASSET = "bitcoin|btc|ethereum|eth|solana|sol|xrp|dogecoin|doge|hype|hyperliquid|bnb";
const CRYPTO_QUESTION = new RegExp(
  `\\b(up or down|${CRYPTO_ASSET})\\b.*\\b(price|above|below|between|up|down|reach|hit|dip)\\b|\\bprice of (${CRYPTO_ASSET})\\b`, "i");
export function categoryOf(ev: Pick<GammaEvent, "tags" | "category">, m?: Pick<GammaMarket, "category" | "question">): string {
  if (m?.question && CRYPTO_QUESTION.test(m.question)) return "crypto";   // price markets, even without tags
  const labels = [...(ev.tags ?? []).map((t) => t.label), ev.category ?? "", m?.category ?? ""].join(" ");
  for (const [re, c] of CATEGORY_MAP) if (re.test(labels)) return c;
  return questionCategory(m?.question) ?? "other";
}

/** Category from question text alone (fallback when tags say nothing). */
export function questionCategory(q: string | null | undefined): string | null {
  if (!q) return null;
  if (CRYPTO_QUESTION.test(q)) return "crypto";
  if (SPORTS_QUESTION.test(q)) return "sports";
  if (POLITICS_QUESTION.test(q)) return "politics";
  if (ECON_QUESTION.test(q)) return "economics";
  return null;
}

/**
 * Resolved outcome from final prices: exactly one outcome at (or within 1e-3 of) 1 means it won.
 * Two-outcome markets map to YES/NO by outcome order (Polymarket lists Yes first); others keep the label.
 */
export function resolvedOutcome(m: GammaMarket): string | null {
  if (!m.closed) return null;
  const outs = parseList(m.outcomes), prices = parseList(m.outcomePrices).map(Number);
  if (outs.length < 2 || prices.length !== outs.length) return null;
  const winners = prices.map((p, i) => [p, i] as const).filter(([p]) => p >= 0.999);
  if (winners.length !== 1) return null;
  const i = winners[0]![1];
  if (outs.length === 2) return i === 0 ? "YES" : "NO";
  return outs[i]!;
}

export function marketRow(m: GammaMarket, ev?: GammaEvent): MarketRow {
  const tokens = parseList(m.clobTokenIds);
  const res = resolvedOutcome(m);
  return {
    id: marketId(m.conditionId), venue: "polymarket", question: m.question, rules: m.description ?? null,
    category: categoryOf(ev ?? {}, m), ends_at: m.endDate ?? null,
    status: res ? "resolved" : m.closed ? "closed" : "open", resolved_outcome: res,
    yes_token: tokens[0] ?? null, no_token: tokens[1] ?? null, series: ev?.slug ?? m.events?.[0]?.slug ?? null, onchain_id: m.conditionId,
    volume: Number(m.volumeNum ?? 0),
    image: m.image || m.icon || null, event_image: ev?.image || ev?.icon || m.events?.[0]?.image || m.events?.[0]?.icon || null,
    event_title: ev?.title ?? m.events?.[0]?.title ?? null, outcome_label: m.groupItemTitle || null,
  };
}

export function tradeId(t: PolyTrade): string {
  return createHash("sha256")
    .update([t.transaction_hash, t.proxy_wallet, t.token_id, t.side, t.size, t.price, t.timestamp].join("|"))
    .digest("hex").slice(0, 32);
}

/** yesToken: the market's first (YES) token, to orient implied prices. */
export function tradeRow(t: PolyTrade, yesToken: string | null) {
  const isYes = yesToken ? t.token_id === yesToken : t.outcome_index === 0;
  const isNo = yesToken ? !isYes : t.outcome_index === 1;
  return {
    id: tradeId(t), condition_id: t.condition_id, market_id: marketId(t.condition_id), token_id: t.token_id,
    outcome: t.outcome ?? "", outcome_index: t.outcome_index ?? 999,
    outcome_side: isYes ? "YES" : isNo ? "NO" : "OTHER", wallet: t.proxy_wallet.toLowerCase(), side: t.side,
    size: t.size, price: t.price, notional_usd: t.size * t.price, implied_yes: isYes ? t.price : 1 - t.price,
    block_time: t.timestamp, tx_hash: t.transaction_hash ?? "", event_slug: t.event_slug ?? "",
  };
}
